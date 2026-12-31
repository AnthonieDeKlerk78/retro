-- Run with tests/rooms.sh against a disposable PostgreSQL cluster.
begin;
set local plpgsql.check_asserts = on;

-- Seed expiry and capacity boundaries without hundreds of network requests.
insert into retro_private.rooms (code, title, sections, expires_at)
values ('OLD123', 'Expired', '{A}', now() - interval '1 second'),
       ('BIG123', 'Full', '{A}', now() + interval '1 hour');
insert into retro_private.members (room_code, display_name)
  select 'BIG123', 'Guest' from generate_series(1, 249);
insert into retro_private.members (room_code, token, display_name, is_host)
values ('BIG123', '11111111-1111-1111-1111-111111111111', 'Host', true),
       ('OLD123', '22222222-2222-2222-2222-222222222222', 'Host', true);
insert into retro_private.notes (room_code, id, author, section_index, color, message)
  select 'BIG123', gen_random_uuid(), '11111111-1111-1111-1111-111111111111',
         0, 'yellow', 'A' from generate_series(1, 500);

set local role anon;

create function pg_temp.expect_error(op text, data jsonb, expected text default 'P0001')
returns void language plpgsql as $$
begin
  begin
    perform public.board_request(op, data);
  exception when others then
    assert sqlstate = expected, format('Unexpected %s failure (%s): %s', op, sqlstate, sqlerrm);
    return;
  end;
  raise exception 'Unexpected success for %', op;
end;
$$;

do $$
declare
  setup jsonb := '{"name":" Alex ","title":" Class ","sections":["A","B"]}';
  host jsonb;
  guest jsonb;
  peer jsonb;
  other_room jsonb;
  post jsonb := jsonb_build_object(
    'id', gen_random_uuid(), 'section', 1, 'color', 'purple', 'message', 'Hello'
  );
  board jsonb;
  invalid jsonb;
begin
  assert not has_schema_privilege('anon','retro_private','USAGE');
  perform pg_temp.expect_error('unknown','{}');
  perform pg_temp.expect_error('join', '{"code":"OLD123","name":"Alex"}', 'P0002');
  perform pg_temp.expect_error('read',
    '{"code":"OLD123","token":"22222222-2222-2222-2222-222222222222","revision":0}', 'P0002');
  perform pg_temp.expect_error('join', '{"code":"BIG123","name":"Alex"}');
  perform pg_temp.expect_error('add', post ||
    '{"code":"BIG123","token":"11111111-1111-1111-1111-111111111111"}');

  for invalid in select value from jsonb_array_elements('[
    {"name":null},{"name":"  "},{"name":25},{"title":""},{"sections":"A"},
    {"sections":[]},{"sections":["A",null]},{"sections":[false]},{"sections":[" "]},
    {"sections":["A","B","C","D","E","F","G","H","I"]}
  ]') loop
    perform pg_temp.expect_error('create', setup || invalid);
  end loop;
  perform pg_temp.expect_error('create', setup || jsonb_build_object('title', repeat('x',71)));
  perform pg_temp.expect_error('create', setup || jsonb_build_object('name', repeat('x',31)));
  perform pg_temp.expect_error('create', setup || jsonb_build_object('sections', array[repeat('x',41)]));

  host := public.board_request('create', setup);
  board := host->'board';
  assert host->>'code' ~ '^[A-HJ-NP-Z2-9]{6}$' and host->>'code' = board->>'code';
  assert (board->>'expiresAt')::timestamptz = now() + interval '24 hours';
  assert board @> '{"title":"Class","name":"Alex","host":true,"memberCount":1,"locked":false}';
  assert board->'revision' = '1';
  assert board->'sections' = '["A","B"]' and board->'notes' = '[]';
  host := host - 'board';
  assert public.board_request('read', host || '{"revision":1}') = '{"unchanged":true}';
  perform pg_temp.expect_error('read', (host - 'token') || '{"revision":1}', 'P0002');
  guest := public.board_request('join', jsonb_build_object(
    'code',lower(host->>'code'), 'name','Alex','host',true,'token',host->>'token'
  ));
  assert guest->'board' @> '{"host":false,"memberCount":2}';
  assert public.board_request('read', host || '{"revision":1}') @> '{"memberCount":2,"revision":2}';
  guest := guest - 'board';
  assert guest->>'token' <> host->>'token';
  peer := public.board_request('join', host || '{"name":"Alex"}') - 'board';
  other_room := public.board_request('create', setup) - 'board';
  perform pg_temp.expect_error('read', host - 'token', 'P0002');
  perform pg_temp.expect_error('read', host || jsonb_build_object('code',other_room->'code'), 'P0002');
  perform pg_temp.expect_error('lock', guest || '{"locked":true}');
  perform pg_temp.expect_error('end', guest);
  perform pg_temp.expect_error('lock', host || '{"locked":"true"}');

  for invalid in select value from jsonb_array_elements('[
    {"message":" "},{"message":[]},{"id":"x"},{"id":null},{"section":-1},{"section":2},
    {"section":0.2},{"section":null},{"section":"1"},{"color":"black"},{"color":null}
  ]') loop
    perform pg_temp.expect_error('add', guest || post || invalid);
  end loop;
  perform pg_temp.expect_error('add', guest || post || jsonb_build_object('message',repeat('x',241)));
  board := public.board_request('add', guest || post);
  assert board->'revision' = '4';
  assert board->'notes'->0 = post || '{"mine":true,"name":"Alex"}';
  assert public.board_request('add', guest || post) = board;
  assert public.board_request('read', host || '{"revision":4}') = '{"unchanged":true}';
  board := public.board_request('read', host);
  assert board->'notes'->0 = post || '{"mine":false,"name":"Alex"}';
  assert position((host->>'token') in board::text) = 0;
  assert position((guest->>'token') in board::text) = 0;
  assert public.board_request('read', other_room)->'notes' = '[]';
  perform pg_temp.expect_error('add', peer || post);
  perform pg_temp.expect_error('edit', host || post);
  perform pg_temp.expect_error('edit', peer || post);
  perform pg_temp.expect_error('remove', peer || post);

  board := public.board_request('edit', guest || post || '{"message":"Edited","color":"green"}');
  assert board->'revision' = '5';
  assert board->'notes'->0 @> '{"message":"Edited","color":"green","mine":true}';
  board := public.board_request('lock', host || '{"locked":true}');
  assert board @> '{"locked":true,"revision":6}';
  perform pg_temp.expect_error('add', guest || post || jsonb_build_object('id',gen_random_uuid()));
  perform pg_temp.expect_error('edit', guest || post);
  perform pg_temp.expect_error('remove', guest || post);
  assert public.board_request('read', guest)->'locked' = 'true';
  assert public.board_request('remove', host || post) @> '{"notes":[],"revision":7}';
  assert public.board_request('read', guest || '{"revision":6}')->'notes' = '[]';
  perform pg_temp.expect_error('edit', host || post);
  perform public.board_request('lock', host || '{"locked":false}');
  perform public.board_request('add', guest || post);
  assert public.board_request('remove', guest || post)->'notes' = '[]';
  perform public.board_request('add', host || post);
  assert public.board_request('end', host) = '{"ended":true}';
  perform pg_temp.expect_error('read', guest, 'P0002');
  perform pg_temp.expect_error('join', host || '{"name":"New"}', 'P0002');
  perform public.board_request('end', other_room);

  perform set_config('request.method', 'POST', true);
  assert public.board_request('read', guest)->>'code' = 'P0002';
  assert current_setting('response.status', true) = '404';
end;
$$;

reset role;
do $$
begin
  assert (select count(*) from retro_private.rooms) = 1; -- only BIG123
  assert (select count(*) from retro_private.members) = 250;
  assert (select count(*) from retro_private.notes) = 500;
end;
$$;
rollback;
