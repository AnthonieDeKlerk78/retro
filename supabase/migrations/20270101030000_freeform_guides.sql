-- Optional floating labels for a free-form board. They reserve space for
-- automatic layout only. Existing notes and manual placements are untouched.
alter table retro_private.boards add column guides jsonb;

create function retro_private.freeform_guides(settings jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  item jsonb;
  labels jsonb := '[]';
begin
  if jsonb_typeof(settings->'visible') is distinct from 'boolean'
     or jsonb_typeof(settings->'labels') is distinct from 'array' then
    raise exception 'Choose whether to show the labels and provide a list of labels.';
  end if;
  if settings - array['visible','labels'] <> '{}'::jsonb then
    raise exception 'Choose valid label settings.';
  end if;
  if jsonb_array_length(settings->'labels') not between 1 and 8 then
    raise exception 'Add between 1 and 8 labels.';
  end if;
  for item in select value from jsonb_array_elements(settings->'labels') loop
    if jsonb_typeof(item) is distinct from 'object' then
      raise exception 'Give each label a title and position.';
    end if;
    if item - array['title','x','y'] <> '{}'::jsonb then
      raise exception 'Choose a valid label.';
    end if;
    labels := labels || jsonb_build_object(
      'title', retro_private.required_text(item->'title', 'Label title', 40),
      'x', retro_private.free_coordinate(item->'x'),
      'y', retro_private.free_coordinate(item->'y')
    );
  end loop;
  return jsonb_build_object('visible', settings->'visible', 'labels', labels);
end;
$$;

-- Only called while holding the room write lock. Assign all missing positions
-- together, preserving existing ones. A 222 x 186 note fits a 242 x 212 slot
-- with 10 and 13 pixels of padding per side. An off-grid note can block at
-- most four slots. A centered 360 x 108 label can touch at most three
-- columns and two rows, so allow up to six more slots for each visible one.
create or replace function retro_private.place_free_notes(session_code text, target_board uuid)
returns void language plpgsql set search_path = '' as $$
declare
  rings integer;
  shown jsonb;
begin
  select case when mode = 'freeform' and guides->'visible' = 'true'::jsonb
              then guides->'labels' else '[]'::jsonb end into shown
    from retro_private.boards where room_code = session_code and id = target_board;
  select ceil(sqrt((4 * count(*) + 6 * jsonb_array_length(shown)) / 24.0))::integer into rings
    from retro_private.notes where room_code = session_code and board_id = target_board;
  with open_slots as (
    select c, r
    from generate_series(-3 * rings, 3 * rings - 1) c
    cross join generate_series(-2 * rings, 2 * rings - 1) r
    -- Reserve the whole padded slot for automatic placement. Hosts and
    -- participants can still drag or deliberately post a note anywhere.
    where not exists (
      select from jsonb_to_recordset(shown) label(x int, y int)
      where 242 * c < label.x + 180 and 242 * (c + 1) > label.x - 180
        and 212 * r < label.y + 54  and 212 * (r + 1) > label.y - 54
    )
    except
    -- Exclude both neighboring columns/rows of a manually moved note.
    select c, r
    from retro_private.notes n
    cross join lateral (values (floor((n.x - 10) / 242.0)::int), (ceil((n.x - 10) / 242.0)::int)) cols(c)
    cross join lateral (values (floor((n.y - 13) / 212.0)::int), (ceil((n.y - 13) / 212.0)::int)) rows(r)
    where n.room_code = session_code and n.board_id = target_board and n.x is not null
  ), ranked as (
    -- Grow a centered 6 x 4 rectangle outwards, filling adjacent slots first.
    select 242 * c + 10 as x, 212 * r + 13 as y,
      row_number() over (order by greatest(2 * abs(2*c+1), 3 * abs(2*r+1)), r, c) as slot
    from open_slots
  ), waiting as (
    select id, row_number() over (order by created_at, id) as slot
    from retro_private.notes where room_code = session_code and board_id = target_board and x is null
  )
  update retro_private.notes n set x = ranked.x, y = ranked.y
    from waiting join ranked using (slot)
    where n.room_code = session_code and n.id = waiting.id;
end;
$$;

-- Keep the existing public RPC and grants. Save guides under the same lock
-- and revision as the board change, and include them in all full snapshots.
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
  requested_guides jsonb;
  entropy bytea;
  note_id uuid;
  owner_token uuid;
  note_message text;
  note_color text;
  requested_style jsonb;
  new_left numeric;
  new_top numeric;
  new_x integer;
  new_y integer;
  note_board uuid;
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
     'image','addImage','removeImage','setTheme','sectionTheme','place','moveNote') or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid board request.';
  end if;
  -- Existing clients omit both options. An explicit change must specify both.
  if action in ('create','newBoard') then
    if payload->>'mode' = 'freeform' then
      payload := '{"layout":"columns","theme":"blank"}'::jsonb || payload;
      if not (payload ? 'sections') or payload->'sections' = '[]'::jsonb then
        payload := payload || '{"sections":["Notes"]}'::jsonb;
      end if;
    else
      payload := '{"mode":"canvas","theme":"meadow"}'::jsonb || payload;
    end if;
  end if;
  if action in ('create','newBoard','setTheme')
     and coalesce(payload->>'mode','') not in ('canvas','fixed','freeform') then
    raise exception 'Choose a board mode.';
  end if;
  if action in ('create','newBoard','setTheme')
     and coalesce(payload->>'theme','') not in ('meadow','ocean','cosmos','cork','voyage')
     and not (payload->>'mode' = 'freeform' and coalesce(payload->>'theme','') = 'blank') then
    raise exception 'Choose a theme.';
  end if;
  if action = 'sectionTheme' and payload->'theme' is distinct from 'null'::jsonb
     and coalesce(payload->>'theme','') not in ('meadow','ocean','cosmos','cork') then
    raise exception 'Choose a theme.';
  end if;
  if payload ? 'guides' then
    if action not in ('create','newBoard','setTheme') or payload->>'mode' is distinct from 'freeform' then
      raise exception 'Labels are only available on free-form boards.';
    end if;
    requested_guides := retro_private.freeform_guides(payload->'guides');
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
    insert into retro_private.boards (room_code, ordinal, title, sections, mode, theme, guides)
      values (room.code, 0, 'Board 1', headings, payload->>'mode', payload->>'theme', requested_guides)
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
    if not member.is_host and action not in ('read','add','remove','edit','image','place','moveNote') then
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
      insert into retro_private.boards (room_code, id, ordinal, title, sections, mode, theme, guides)
        values (room.code, new_id, board_count, retro_private.required_text(payload->'title', 'Board title', 50),
          retro_private.arrange(payload->'sections', payload->>'layout'), payload->>'mode', payload->>'theme',
          requested_guides);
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
    if action = 'setTheme' and requested_guides is not null then
      update retro_private.boards set guides = requested_guides
        where room_code = room.code and id = target.id;
    end if;
    if action = 'setTheme' and target.mode <> 'freeform' and payload->>'mode' = 'freeform' then
      perform retro_private.place_free_notes(room.code, target.id);
    end if;
    if target.ordinal = 0 and action in ('addSection','renameSection') then
      room.sections := array(
        select item->>'title' from retro_private.boards b, jsonb_array_elements(b.sections) item
        where b.room_code = room.code and b.ordinal = 0
      );
    end if;
    changed := true;
  elsif action in ('add','edit','remove','place','moveNote') then
    if room.locked and not member.is_host then
      raise exception 'The host has locked this board.';
    end if;
    note_id := retro_private.object_id(payload->'id');
    select author, board_id into owner_token, note_board from retro_private.notes
      where room_code = room.code and id = note_id;
    if action <> 'add' and owner_token is null then
      raise exception 'This note no longer exists.';
    end if;
    if owner_token <> member.token and not (action in ('remove','place','moveNote') and member.is_host) then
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
      if target.mode = 'freeform' then
        payload := '{"section":0}'::jsonb || payload;
        if payload ? 'x' or payload ? 'y' then
          new_x := retro_private.free_coordinate(payload->'x');
          new_y := retro_private.free_coordinate(payload->'y');
        end if;
      elsif payload ? 'x' or payload ? 'y' then
        raise exception 'Choose a free-form board to position notes.';
      end if;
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
      insert into retro_private.notes (room_code, board_id, id, author, section_index, color, message, style, x, y)
        values (room.code, target.id, note_id, member.token, (payload->>'section')::integer,
                note_color, note_message, requested_style, new_x, new_y);
      if target.mode = 'freeform' and new_x is null then
        perform retro_private.place_free_notes(room.code, target.id);
      end if;
      changed := true;
    elsif action = 'edit' then
      update retro_private.notes
        set color = note_color, message = note_message, style = coalesce(requested_style, style)
        where room_code = room.code and id = note_id
          and (color, message, style) is distinct from
              (note_color, note_message, coalesce(requested_style, style));
      changed := found;
    elsif action = 'moveNote' then
      if not exists (select from retro_private.boards
                     where room_code = room.code and id = note_board and mode = 'freeform') then
        raise exception 'Choose a free-form board to position notes.';
      end if;
      new_x := retro_private.free_coordinate(payload->'x');
      new_y := retro_private.free_coordinate(payload->'y');
      update retro_private.notes set x = new_x, y = new_y
        where room_code = room.code and id = note_id and (x, y) is distinct from (new_x, new_y);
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
      ) || case when b.guides is null then '{}'::jsonb else jsonb_build_object('guides', b.guides) end
        order by b.ordinal) from retro_private.boards b where b.room_code = room.code
    ),
    'notes', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', n.id, 'boardId', n.board_id, 'section', n.section_index, 'message', n.message,
        'color', n.color, 'name', m.display_name, 'mine', n.author = member.token,
        'style', n.style, 'left', n.fixed_left, 'top', n.fixed_top, 'x', n.x, 'y', n.y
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
