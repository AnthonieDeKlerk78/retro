-- Each board gets a random topic independent of its client-supplied ID.
-- Only the room snapshot exposes it, after enrollment or token validation.
alter table retro_private.boards
  add column cursor_channel uuid not null default gen_random_uuid(),
  add column mode text not null default 'canvas' check (mode in ('canvas', 'fixed')),
  add column theme text not null default 'meadow' check (theme in ('meadow','ocean','cosmos','cork')),
  add column background_id uuid,
  add foreign key (room_code, background_id) references retro_private.images (room_code, id)
    on delete set null (background_id);

-- Null means use the client's standard note appearance or automatic placement.
alter table retro_private.notes
  add column style jsonb,
  add column fixed_left numeric(7,6) check (fixed_left between 0 and 1),
  add column fixed_top numeric(7,6) check (fixed_top between 0 and 1),
  add check ((fixed_left is null) = (fixed_top is null));

-- Make existing clients poll a complete snapshot, including backfilled boards.
update retro_private.rooms set revision = revision + 1;

create function retro_private.note_style(value jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(value) is distinct from 'object' then
    raise exception 'Choose a valid note style.';
  end if;
  if value - array['font','paper','trim','sticker'] <> '{}'::jsonb
     or coalesce(value->>'font','') not in ('hand','round','mono')
     or coalesce(value->>'paper','') not in ('plain','lines','dots','grid')
     or coalesce(value->>'trim','') not in ('tape','pin','none')
     or jsonb_typeof(value->'sticker') is distinct from 'string'
     or char_length(value->>'sticker') > 8 then
    raise exception 'Choose a valid note style.';
  end if;
  return value;
end;
$$;

create function retro_private.note_coordinate(value jsonb)
returns numeric language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(value) is distinct from 'number' then
    raise exception 'Choose a valid note position.';
  end if;
  if value::numeric not between 0 and 1 then
    raise exception 'Choose a valid note position.';
  end if;
  return round(value::numeric, 6);
end;
$$;

-- Only invoked after a host check and under the room's write lock.
create or replace function retro_private.change_board(action text, payload jsonb, b retro_private.boards)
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
  if action in ('renameSection','sectionTheme') or (action = 'position' and payload ? 'section') then
    if jsonb_typeof(payload->'section') is distinct from 'number'
       or payload->>'section' !~ '^[0-7]$' then
      raise exception 'Choose a section on this board.';
    end if;
    section_path := array[payload->>'section'];
    section := b.sections #> section_path;
    if section is null then raise exception 'Choose a section on this board.'; end if;
  end if;

  if action = 'setTheme' then
    if payload ? 'backgroundId' and payload->'backgroundId' <> 'null'::jsonb then
      picture := retro_private.object_id(payload->'backgroundId');
      if not exists (select from retro_private.images
                     where room_code = b.room_code and board_id = b.id and id = picture) then
        raise exception 'Choose a background image from this board.';
      end if;
    end if;
    update retro_private.boards
      set mode = payload->>'mode', theme = payload->>'theme', background_id = picture
      where room_code = b.room_code and id = b.id;
    return;
  elsif action = 'sectionTheme' then
    section := section - 'theme';
    if payload->'theme' <> 'null'::jsonb then
      section := section || jsonb_build_object('theme', payload->'theme');
    end if;
    b.sections := jsonb_set(b.sections, section_path, section);
  elsif action = 'addImage' then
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
    -- Overlay new geometry on each section so its theme follows its stable index.
    select jsonb_agg((b.sections -> (ordinality::int - 1)) || value order by ordinality)
      into b.sections
      from jsonb_array_elements(retro_private.arrange(
        jsonb_path_query_array(b.sections, '$[*].title'), payload->>'layout'
      )) with ordinality;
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
  requested_style jsonb;
  new_left numeric;
  new_top numeric;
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
     'image','addImage','removeImage','setTheme','sectionTheme','place') or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid board request.';
  end if;
  -- Existing clients omit both options. An explicit change must specify both.
  if action in ('create','newBoard') then
    payload := '{"mode":"canvas","theme":"meadow"}'::jsonb || payload;
  end if;
  if action in ('create','newBoard','setTheme')
     and coalesce(payload->>'mode','') not in ('canvas','fixed') then
    raise exception 'Choose a board mode.';
  end if;
  if action in ('create','newBoard','setTheme','sectionTheme')
     and (action <> 'sectionTheme' or payload->'theme' is distinct from 'null'::jsonb)
     and coalesce(payload->>'theme','') not in ('meadow','ocean','cosmos','cork') then
    raise exception 'Choose a theme.';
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
    insert into retro_private.boards (room_code, ordinal, title, sections, mode, theme)
      values (room.code, 0, 'Board 1', headings, payload->>'mode', payload->>'theme')
      returning id into room.focus_board_id;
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
    if not member.is_host and action not in ('read','add','remove','edit','image','place') then
      raise exception 'Only the host can do that.';
    end if;
  end if;

  if action in ('add','renameBoard','focus','addSection','renameSection','position','layout',
                'image','addImage','removeImage','setTheme','sectionTheme') then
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
      insert into retro_private.boards (room_code, id, ordinal, title, sections, mode, theme)
        values (room.code, new_id, board_count, retro_private.required_text(payload->'title', 'Board title', 50),
          retro_private.arrange(payload->'sections', payload->>'layout'), payload->>'mode', payload->>'theme');
      room.focus_board_id := new_id;
      room.focus_version := room.focus_version + 1;
      changed := true;
    end if;
  elsif action = 'focus' then
    room.focus_board_id := target.id;
    room.focus_version := room.focus_version + 1;
    changed := true;
  elsif action in ('renameBoard','addSection','renameSection','position','layout',
                   'addImage','removeImage','setTheme','sectionTheme') then
    perform retro_private.change_board(action, payload, target);
    if target.ordinal = 0 and action in ('addSection','renameSection') then
      room.sections := array(
        select item->>'title' from retro_private.boards b, jsonb_array_elements(b.sections) item
        where b.room_code = room.code and b.ordinal = 0
      );
    end if;
    changed := true;
  elsif action in ('add','edit','remove','place') then
    if room.locked and not member.is_host then
      raise exception 'The host has locked this board.';
    end if;
    note_id := retro_private.object_id(payload->'id');
    select author into owner_token from retro_private.notes
      where room_code = room.code and id = note_id;
    if action <> 'add' and owner_token is null then
      raise exception 'This note no longer exists.';
    end if;
    if owner_token <> member.token and not (action in ('remove','place') and member.is_host) then
      raise exception 'You can only change your own notes.';
    end if;

    if action in ('add','edit') then
      if payload ? 'style' then
        requested_style := retro_private.note_style(payload->'style');
      end if;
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
      insert into retro_private.notes (room_code, board_id, id, author, section_index, color, message, style)
        values (room.code, target.id, note_id, member.token, (payload->>'section')::integer,
                note_color, note_message, requested_style);
      changed := true;
    elsif action = 'edit' then
      update retro_private.notes
        set color = note_color, message = note_message, style = coalesce(requested_style, style)
        where room_code = room.code and id = note_id
          and (color, message, style) is distinct from
              (note_color, note_message, coalesce(requested_style, style));
      changed := found;
    elsif action = 'place' then
      new_left := retro_private.note_coordinate(payload->'left');
      new_top := retro_private.note_coordinate(payload->'top');
      update retro_private.notes set fixed_left = new_left, fixed_top = new_top
        where room_code = room.code and id = note_id
          and (fixed_left, fixed_top) is distinct from (new_left, new_top);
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
        'id', b.id, 'title', b.title, 'sections', b.sections,
        'cursorChannel', b.cursor_channel, 'theme', b.theme, 'mode', b.mode, 'backgroundId', b.background_id,
        'images', coalesce((
          select jsonb_agg(i.placement || jsonb_build_object('id', i.id, 'alt', i.alt, 'ratio', i.ratio)
                           order by i.created_at, i.id)
          from retro_private.images i where i.room_code = room.code and i.board_id = b.id
        ), '[]'::jsonb)
      ) order by b.ordinal) from retro_private.boards b where b.room_code = room.code
    ),
    'notes', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', n.id, 'boardId', n.board_id, 'section', n.section_index, 'message', n.message,
        'color', n.color, 'name', m.display_name, 'mine', n.author = member.token,
        'style', n.style, 'left', n.fixed_left, 'top', n.fixed_top
      )) order by n.created_at, n.id)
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
