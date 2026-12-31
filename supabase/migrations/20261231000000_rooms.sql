-- The public RPC is the only client entry point. A room code lets someone join,
-- while each device's unlisted UUID controls its own notes and host privileges.
create schema if not exists retro_private;
revoke all on schema retro_private from public;

create table if not exists retro_private.rooms (
  code text primary key,
  title text not null,
  sections text[] not null,
  locked boolean not null default false,
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index if not exists rooms_expiry on retro_private.rooms (expires_at);
alter table retro_private.rooms add column if not exists revision integer not null default 0;

create table if not exists retro_private.members (
  room_code text references retro_private.rooms on delete cascade,
  token uuid not null default gen_random_uuid(),
  display_name text not null,
  is_host boolean not null default false,
  primary key (room_code, token)
);

create table if not exists retro_private.notes (
  room_code text not null,
  id uuid not null,
  author uuid not null,
  section_index integer not null,
  color text not null,
  message text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (room_code, id),
  foreign key (room_code, author) references retro_private.members on delete cascade
);

create or replace function retro_private.required_text(value jsonb, label text, max_length int)
returns text language plpgsql immutable set search_path = '' as $$
declare
  cleaned text;
begin
  if jsonb_typeof(value) = 'string' then
    cleaned := btrim(value #>> '{}', E' \t\r\n\f');
  end if;
  if cleaned is null or cleaned ~ '^[[:space:]]*$' or length(cleaned) > max_length then
    raise exception '% must be between 1 and % characters.', label, max_length;
  end if;
  return cleaned;
end;
$$;

create or replace function public.board_request(action text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  room retro_private.rooms%rowtype;
  member retro_private.members%rowtype;
  room_code_input text;
  person_name text;
  room_title text;
  headings text[];
  entropy bytea;
  note_id uuid;
  owner_token uuid;
  note_message text;
  note_color text;
  changed boolean := false;
  board jsonb;
begin
  if action is null or action not in ('create','join','read','add','edit','remove','lock','end')
     or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'Invalid board request.';
  end if;
  if action in ('create','join') then
    person_name := retro_private.required_text(payload->'name', 'Your name', 30);
  end if;

  if action = 'create' then
    room_title := retro_private.required_text(payload->'title', 'Session title', 70);
    if jsonb_typeof(payload->'sections') is distinct from 'array' then
      raise exception 'Add between 1 and 8 sections.';
    end if;
    if jsonb_array_length(payload->'sections') not between 1 and 8 then
      raise exception 'Add between 1 and 8 sections.';
    end if;
    headings := array(
      select retro_private.required_text(value, 'Section title', 40)
      from jsonb_array_elements(payload->'sections') with ordinality order by ordinality
    );

    -- Expiry is enforced on every lookup. Sweep expired data on new sessions
    -- so that no scheduling extension or background worker is required.
    delete from retro_private.rooms where expires_at <= now();
    loop
      entropy := uuid_send(gen_random_uuid());
      room_code_input := '';
      for i in 0..5 loop
        room_code_input := room_code_input ||
          substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(entropy, i) % 32, 1);
      end loop;
      insert into retro_private.rooms (code, title, sections)
        values (room_code_input, room_title, headings)
        on conflict do nothing returning * into room;
      exit when found;
    end loop;
  else
    room_code_input := upper(btrim(payload->>'code'));
    -- Serialize changes per room so lock checks, note limits and writes are
    -- atomic. Display polling takes no row locks.
    if action <> 'read' then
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
  end if;

  if action in ('lock','end') then
    if not member.is_host then
      raise exception 'Only the host can do that.';
    end if;
    if action = 'end' then
      delete from retro_private.rooms where code = room.code;
      return '{"ended":true}'::jsonb;
    end if;
    if jsonb_typeof(payload->'locked') is distinct from 'boolean' then
      raise exception 'Choose whether the board should be locked.';
    end if;
    changed := room.locked <> (payload->>'locked')::boolean;
    room.locked := (payload->>'locked')::boolean;
  end if;

  if action in ('add','edit','remove') then
    if room.locked and not member.is_host then
      raise exception 'The host has locked this board.';
    end if;
    begin
      note_id := coalesce(payload->>'id', '')::uuid;
    exception when invalid_text_representation then
      raise exception 'Invalid note ID.';
    end;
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
      -- Retrying a successful post with the same client UUID is a no-op.
      if jsonb_typeof(payload->'section') is distinct from 'number'
         or payload->>'section' !~ '^[0-7]$' then
        raise exception 'Choose a section on this board.';
      end if;
      if (payload->>'section')::integer >= cardinality(room.sections) then
        raise exception 'Choose a section on this board.';
      end if;
      if (select count(*) from retro_private.notes where room_code = room.code) >= 500 then
        raise exception 'This board is full. Remove a note before adding another.';
      end if;
      insert into retro_private.notes (room_code, id, author, section_index, color, message)
        values (room.code, note_id, member.token, (payload->>'section')::integer, note_color, note_message);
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
    update retro_private.rooms set locked = room.locked, revision = revision + 1
      where code = room.code returning * into room;
  end if;

  -- Explicitly project public fields. No member token belongs in a snapshot.
  board := jsonb_build_object(
    'code', room.code, 'title', room.title, 'sections', room.sections,
    'locked', room.locked, 'expiresAt', room.expires_at, 'revision', room.revision,
    'name', member.display_name, 'host', member.is_host,
    'memberCount', (select count(*) from retro_private.members where room_code = room.code),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'section', n.section_index, 'message', n.message, 'color', n.color,
        'name', m.display_name, 'mine', n.author = member.token
      ) order by n.created_at, n.id)
      from retro_private.notes n
      join retro_private.members m on m.room_code = n.room_code and m.token = n.author
      where n.room_code = room.code
    ), '[]'::jsonb)
  );
  if action in ('create','join') then
    return jsonb_build_object('code', room.code, 'token', member.token, 'board', board);
  end if;
  return board;
end;
$$;

revoke all on function public.board_request(text, jsonb) from public;
do $$
begin
  if exists (select from pg_roles where rolname = 'anon') then
    grant execute on function public.board_request(text, jsonb) to anon;
  end if;
end;
$$;
