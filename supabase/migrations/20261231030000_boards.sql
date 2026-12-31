-- A room remains the access and expiry boundary. Sections keep stable, zero-based
-- indices within their board so moving or renaming one preserves all its notes.
create table retro_private.boards (
  room_code text not null references retro_private.rooms on delete cascade,
  id uuid not null default gen_random_uuid(),
  ordinal smallint not null check (ordinal between 0 and 11),
  title text not null,
  sections jsonb not null check (
    jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) between 1 and 8
  ),
  primary key (room_code, id),
  unique (room_code, ordinal)
);

create table retro_private.images (
  room_code text not null,
  board_id uuid not null,
  id uuid not null,
  alt text not null,
  placement jsonb not null,
  ratio numeric not null check (ratio between 0.1 and 10),
  jpeg bytea not null check (octet_length(jpeg) <= 675000),
  created_at timestamptz not null default clock_timestamp(),
  primary key (room_code, id),
  foreign key (room_code, board_id) references retro_private.boards on delete cascade
);
revoke all on retro_private.boards, retro_private.images from public, anon;

create function retro_private.arrange(headings jsonb, layout text)
returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(layout, '') not in ('columns', 'grid', 'rows') then
    raise exception 'Choose columns, grid or rows.';
  end if;
  if jsonb_typeof(headings) is distinct from 'array' then
    raise exception 'Add between 1 and 8 sections.';
  end if;
  if jsonb_array_length(headings) not between 1 and 8 then
    raise exception 'Add between 1 and 8 sections.';
  end if;
  return (
    select jsonb_agg(jsonb_build_object(
      'title', retro_private.required_text(heading, 'Section title', 40),
      'x', case layout when 'columns' then i * 460 when 'grid' then (i % 2) * 588 else 0 end,
      'y', case layout when 'columns' then 0 when 'grid' then (i / 2) * 396 else i * 396 end,
      'width', case layout when 'columns' then 432 when 'grid' then 560 else 1360 end
    ) order by i)
    from (select value heading, ordinality - 1 i
          from jsonb_array_elements(headings) with ordinality) as items
  );
end;
$$;

-- Backfill active sessions in place. The first board also serves older clients.
alter table retro_private.rooms
  add column focus_board_id uuid,
  add column focus_version integer not null default 0;
insert into retro_private.boards (room_code, ordinal, title, sections)
  select code, 0, 'Board 1', retro_private.arrange(to_jsonb(sections), 'columns')
  from retro_private.rooms;
update retro_private.rooms r set focus_board_id = b.id, revision = r.revision + 1
  from retro_private.boards b where r.code = b.room_code;
alter table retro_private.notes add column board_id uuid;
update retro_private.notes n set board_id = b.id
  from retro_private.boards b where n.room_code = b.room_code;
alter table retro_private.notes
  alter column board_id set not null,
  add foreign key (room_code, board_id) references retro_private.boards on delete cascade;

create function retro_private.object_id(value jsonb)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(value) is distinct from 'string' or
     (value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Invalid ID.';
  end if;
  return (value #>> '{}')::uuid;
end;
$$;

create function retro_private.placement(payload jsonb, is_image boolean)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  w numeric;
begin
  if jsonb_typeof(payload->'x') is distinct from 'number' or
     jsonb_typeof(payload->'y') is distinct from 'number' or
     jsonb_typeof(payload->'width') is distinct from 'number' then
    raise exception 'Choose a valid position and width.';
  end if;
  w := (payload->>'width')::numeric;
  if abs((payload->>'x')::numeric) > 1000000 or abs((payload->>'y')::numeric) > 1000000
     or trunc(w) <> w or (is_image and w not between 100 and 1800)
     or (not is_image and w not between 280 and 1600) then
    raise exception 'Choose a valid position and width.';
  end if;
  return jsonb_build_object('x', round((payload->>'x')::numeric, 3),
    'y', round((payload->>'y')::numeric, 3), 'width', w::int);
end;
$$;

create function retro_private.jpeg_bytes(value jsonb)
returns bytea language plpgsql immutable set search_path = '' as $$
declare
  encoded text;
  bytes bytea;
begin
  if jsonb_typeof(value) is distinct from 'string' then
    raise exception 'Choose a JPEG image.';
  end if;
  encoded := value #>> '{}';
  if octet_length(encoded) > 900000 then
    raise exception 'The image is too large.';
  end if;
  begin
    bytes := decode(encoded, 'base64');
  exception when data_exception then
    raise exception 'Choose a valid JPEG image.';
  end;
  if octet_length(bytes) < 12 or substr(bytes, 1, 3) <> decode('ffd8ff','hex')
     or substr(bytes, octet_length(bytes) - 1) <> decode('ffd9','hex')
     or replace(encode(bytes, 'base64'), E'\n', '') <> encoded then
    raise exception 'Choose a valid JPEG image.';
  end if;
  return bytes;
end;
$$;

-- Only invoked after a host check and under the room's write lock.
create function retro_private.change_board(action text, payload jsonb, b retro_private.boards)
returns void language plpgsql set search_path = '' as $$
declare
  section_path text[];
  section jsonb;
  picture uuid;
  ratio_value numeric;
begin
  if action = 'position' and (payload ? 'section') = (payload ? 'imageId') then
    raise exception 'Choose one section or image.';
  end if;
  if action = 'renameSection' or (action = 'position' and payload ? 'section') then
    if jsonb_typeof(payload->'section') is distinct from 'number'
       or payload->>'section' !~ '^[0-7]$' then
      raise exception 'Choose a section on this board.';
    end if;
    section_path := array[payload->>'section'];
    section := b.sections #> section_path;
    if section is null then raise exception 'Choose a section on this board.'; end if;
  end if;

  if action = 'addImage' then
    picture := retro_private.object_id(payload->'id');
    if jsonb_typeof(payload->'alt') is distinct from 'string' or length(payload->>'alt') > 100 then
      raise exception 'Image descriptions can have up to 100 characters.';
    end if;
    if jsonb_typeof(payload->'ratio') is distinct from 'number' then
      raise exception 'Invalid image dimensions.';
    end if;
    ratio_value := (payload->>'ratio')::numeric;
    if ratio_value not between 0.1 and 10 then raise exception 'Invalid image dimensions.'; end if;
    if exists (select from retro_private.images where room_code = b.room_code and id = picture) then
      raise exception 'This image is already on the board.';
    end if;
    if (select count(*) from retro_private.images where room_code = b.room_code) >= 20 then
      raise exception 'A session can hold up to 20 images.';
    end if;
    insert into retro_private.images (room_code, board_id, id, alt, placement, ratio, jpeg)
      values (b.room_code, b.id, picture, btrim(payload->>'alt'),
        retro_private.placement(payload, true), round(ratio_value, 8),
        retro_private.jpeg_bytes(payload->'data'));
    return;
  elsif action = 'removeImage' or (action = 'position' and payload ? 'imageId') then
    picture := retro_private.object_id(payload->'imageId');
    if action = 'removeImage' then
      delete from retro_private.images where room_code = b.room_code and board_id = b.id and id = picture;
    else
      update retro_private.images set placement = retro_private.placement(payload, true)
        where room_code = b.room_code and board_id = b.id and id = picture;
    end if;
    if not found then raise exception 'This image is no longer on the board.'; end if;
    return;
  elsif action = 'renameBoard' then
    b.title := retro_private.required_text(payload->'title', 'Board title', 50);
  elsif action = 'layout' then
    b.sections := retro_private.arrange(jsonb_path_query_array(b.sections, '$[*].title'), payload->>'layout');
  elsif action = 'addSection' then
    if jsonb_array_length(b.sections) >= 8 then raise exception 'A board can have up to 8 sections.'; end if;
    b.sections := b.sections || jsonb_build_array(retro_private.placement(payload, false) ||
      jsonb_build_object('title', retro_private.required_text(payload->'title', 'Section title', 40)));
  elsif action = 'renameSection' then
    b.sections := jsonb_set(b.sections, section_path, section ||
      jsonb_build_object('title', retro_private.required_text(payload->'title', 'Section title', 40)));
  elsif action = 'position' then
    b.sections := jsonb_set(b.sections, section_path, section || retro_private.placement(payload, false));
  else
    raise exception 'Invalid board action.';
  end if;
  update retro_private.boards set title = b.title, sections = b.sections
    where room_code = b.room_code and id = b.id;
end;
$$;

-- The public security-definer wrapper retains its existing grants and remains
-- the only client entry point. All new helpers run with invoker privileges.
create or replace function retro_private.board_request(action text, payload jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  room retro_private.rooms%rowtype;
  member retro_private.members%rowtype;
  target retro_private.boards%rowtype;
  room_code_input text;
  person_name text;
  room_title text;
  headings jsonb;
  entropy bytea;
  note_id uuid;
  owner_token uuid;
  note_message text;
  note_color text;
  new_id uuid;
  board_count int;
  picture uuid;
  image_data text;
  changed boolean := false;
  legacy boolean := coalesce(current_setting('request.method', true), '') <> ''
                    and payload->>'clientVersion' is distinct from '2';
  board jsonb;
begin
  if action is null or action not in ('create','join','read','add','edit','remove','lock','end',
     'newBoard','renameBoard','focus','addSection','renameSection','position','layout',
     'image','addImage','removeImage') or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid board request.';
  end if;
  if action in ('create','join') then
    person_name := retro_private.required_text(payload->'name', 'Your name', 30);
  end if;

  if action = 'create' then
    room_title := retro_private.required_text(payload->'title', 'Session title', 70);
    headings := retro_private.arrange(payload->'sections',
      case when payload ? 'layout' then payload->>'layout' else 'columns' end);

    delete from retro_private.rooms where expires_at <= now();
    loop
      entropy := uuid_send(gen_random_uuid());
      room_code_input := '';
      for i in 0..5 loop
        room_code_input := room_code_input ||
          substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(entropy, i) % 32, 1);
      end loop;
      insert into retro_private.rooms (code, title, sections)
        values (room_code_input, room_title, array(select value->>'title' from jsonb_array_elements(headings)))
        on conflict do nothing returning * into room;
      exit when found;
    end loop;
    insert into retro_private.boards (room_code, ordinal, title, sections)
      values (room.code, 0, 'Board 1', headings) returning id into room.focus_board_id;
  else
    room_code_input := upper(btrim(payload->>'code'));
    -- Serialize changes per session. Reads and individual image loads need no write lock.
    if action not in ('read','image') then
      perform 1 from retro_private.rooms where code = room_code_input for update;
    end if;
    select * into room from retro_private.rooms
      where code = room_code_input and expires_at > now();
    if not found then
      raise exception 'Room not found or expired. Check the room code.' using errcode = 'P0002';
    end if;
  end if;

  if action in ('create','join') then
    if (select count(*) from retro_private.members where room_code = room.code) >= 250 then
      raise exception 'This room is full.';
    end if;
    insert into retro_private.members (room_code, display_name, is_host)
      values (room.code, person_name, action = 'create') returning * into member;
    changed := true;
  else
    select * into member from retro_private.members
      where room_code = room.code and token::text = payload->>'token';
    if not found then
      raise exception 'Your session is no longer valid. Please join again.' using errcode = 'P0002';
    end if;
    if action = 'read' and payload->'revision' = to_jsonb(room.revision) then
      return '{"unchanged":true}'::jsonb;
    end if;
    if not member.is_host and action not in ('read','add','remove','edit','image') then
      raise exception 'Only the host can do that.';
    end if;
  end if;

  if action in ('add','renameBoard','focus','addSection','renameSection','position','layout',
                'image','addImage','removeImage') then
    if action = 'add' and not (payload ? 'boardId') then
      select * into target from retro_private.boards where room_code = room.code and ordinal = 0;
    else
      select * into target from retro_private.boards
        where room_code = room.code and id = retro_private.object_id(payload->'boardId');
    end if;
    if not found then raise exception 'Choose a board in this session.'; end if;
  end if;

  if action = 'image' then
    picture := retro_private.object_id(payload->'imageId');
    select replace(encode(jpeg,'base64'), E'\n', '') into image_data
      from retro_private.images
      where room_code = room.code and board_id = target.id and id = picture;
    if not found then raise exception 'This image is no longer on the board.'; end if;
    return jsonb_build_object('data', image_data);
  elsif action = 'end' then
    delete from retro_private.rooms where code = room.code;
    return '{"ended":true}'::jsonb;
  elsif action = 'lock' then
    if jsonb_typeof(payload->'locked') is distinct from 'boolean' then
      raise exception 'Choose whether the board should be locked.';
    end if;
    changed := room.locked <> (payload->>'locked')::boolean;
    room.locked := (payload->>'locked')::boolean;
  elsif action = 'newBoard' then
    new_id := retro_private.object_id(payload->'id');
    select count(*) into board_count from retro_private.boards where room_code = room.code;
    if not exists (select from retro_private.boards where room_code = room.code and id = new_id) then
      if board_count >= 12 then raise exception 'A session can have up to 12 boards.'; end if;
      insert into retro_private.boards (room_code, id, ordinal, title, sections)
        values (room.code, new_id, board_count, retro_private.required_text(payload->'title', 'Board title', 50),
          retro_private.arrange(payload->'sections', payload->>'layout'));
      room.focus_board_id := new_id;
      room.focus_version := room.focus_version + 1;
      changed := true;
    end if;
  elsif action = 'focus' then
    room.focus_board_id := target.id;
    room.focus_version := room.focus_version + 1;
    changed := true;
  elsif action in ('renameBoard','addSection','renameSection','position','layout','addImage','removeImage') then
    perform retro_private.change_board(action, payload, target);
    if target.ordinal = 0 and action in ('addSection','renameSection') then
      room.sections := array(
        select item->>'title' from retro_private.boards b, jsonb_array_elements(b.sections) item
        where b.room_code = room.code and b.ordinal = 0
      );
    end if;
    changed := true;
  elsif action in ('add','edit','remove') then
    if room.locked and not member.is_host then
      raise exception 'The host has locked this board.';
    end if;
    note_id := retro_private.object_id(payload->'id');
    select author into owner_token from retro_private.notes
      where room_code = room.code and id = note_id;
    if action <> 'add' and owner_token is null then
      raise exception 'This note no longer exists.';
    end if;
    if owner_token <> member.token and not (action = 'remove' and member.is_host) then
      raise exception 'You can only change your own notes.';
    end if;

    if action in ('add','edit') then
      note_message := retro_private.required_text(payload->'message', 'Your note', 240);
      note_color := payload->>'color';
      if note_color is null or note_color not in ('yellow','pink','blue','green','purple','orange') then
        raise exception 'Choose a note color.';
      end if;
    end if;
    if action = 'add' and owner_token is null then
      if jsonb_typeof(payload->'section') is distinct from 'number'
         or payload->>'section' !~ '^[0-7]$' then
        raise exception 'Choose a section on this board.';
      end if;
      if (payload->>'section')::integer >= jsonb_array_length(target.sections) then
        raise exception 'Choose a section on this board.';
      end if;
      if (select count(*) from retro_private.notes where room_code = room.code) >= 500 then
        raise exception 'This session is full. Remove a note before adding another.';
      end if;
      insert into retro_private.notes (room_code, board_id, id, author, section_index, color, message)
        values (room.code, target.id, note_id, member.token, (payload->>'section')::integer, note_color, note_message);
      changed := true;
    elsif action = 'edit' then
      update retro_private.notes set color = note_color, message = note_message
        where room_code = room.code and id = note_id
          and (color, message) is distinct from (note_color, note_message);
      changed := found;
    elsif action = 'remove' then
      delete from retro_private.notes where room_code = room.code and id = note_id;
      changed := true;
    end if;
  end if;

  if changed then
    update retro_private.rooms set locked = room.locked, sections = room.sections,
      focus_board_id = room.focus_board_id, focus_version = room.focus_version,
      revision = revision + 1 where code = room.code returning * into room;
  end if;

  -- Snapshots contain placement metadata only. Images are fetched on demand
  -- with the same room credentials and never included in the polling payload.
  board := jsonb_build_object(
    'code', room.code, 'title', room.title, 'sections', room.sections,
    'locked', room.locked, 'expiresAt', room.expires_at, 'revision', room.revision,
    'name', member.display_name, 'host', member.is_host,
    'memberCount', (select count(*) from retro_private.members where room_code = room.code),
    'focusBoardId', room.focus_board_id, 'focusVersion', room.focus_version,
    'boards', (
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'title', b.title, 'sections', b.sections, 'images', coalesce((
          select jsonb_agg(i.placement || jsonb_build_object('id', i.id, 'alt', i.alt, 'ratio', i.ratio)
                           order by i.created_at, i.id)
          from retro_private.images i where i.room_code = room.code and i.board_id = b.id
        ), '[]'::jsonb)
      ) order by b.ordinal) from retro_private.boards b where b.room_code = room.code
    ),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'boardId', n.board_id, 'section', n.section_index, 'message', n.message,
        'color', n.color, 'name', m.display_name, 'mine', n.author = member.token
      ) order by n.created_at, n.id)
      from retro_private.notes n
      join retro_private.members m on m.room_code = n.room_code and m.token = n.author
      where n.room_code = room.code and (not legacy or n.board_id = (
        select id from retro_private.boards where room_code = room.code and ordinal = 0
      ))
    ), '[]'::jsonb)
  );
  if action in ('create','join') then
    return jsonb_build_object('code', room.code, 'token', member.token, 'board', board);
  end if;
  return board;
end;
$$;
