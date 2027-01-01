-- Run with tests/rooms.sh against a disposable PostgreSQL cluster.
begin;
set local plpgsql.check_asserts = on;

-- Seed expiry and capacity boundaries without hundreds of network requests.
insert into retro_private.rooms (code, title, sections, expires_at)
values ('OLD123', 'Expired', '{A}', now() - interval '1 second'),
       ('BIG123', 'Full', '{A}', now() + interval '1 hour');
insert into retro_private.boards (room_code, ordinal, title, sections)
  select code, 0, 'Board 1', retro_private.arrange(to_jsonb(sections), 'columns') from retro_private.rooms;
insert into retro_private.members (room_code, display_name)
  select 'BIG123', 'Guest' from generate_series(1, 249);
insert into retro_private.members (room_code, token, display_name, is_host)
values ('BIG123', '11111111-1111-1111-1111-111111111111', 'Host', true),
       ('OLD123', '22222222-2222-2222-2222-222222222222', 'Host', true);
insert into retro_private.notes (room_code, board_id, id, author, section_index, color, message)
  select 'BIG123', (select id from retro_private.boards where room_code = 'BIG123'), gen_random_uuid(), '11111111-1111-1111-1111-111111111111',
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
  assert board->'notes'->0 = post || jsonb_build_object('boardId', board->'boards'->0->'id') || '{"mine":true,"name":"Alex"}';
  assert public.board_request('add', guest || post) = board;
  assert public.board_request('read', host || '{"revision":4}') = '{"unchanged":true}';
  board := public.board_request('read', host);
  assert board->'notes'->0 = post || jsonb_build_object('boardId', board->'boards'->0->'id') || '{"mine":false,"name":"Alex"}';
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

-- Exercise all canvas operations as the public API role, including cross-room
-- access attempts and accidental requests from pre-canvas browser tabs.
do $$
declare
  session_spec jsonb := '{"name":"Host","title":"Review","sections":["A","B","C"],"layout":"grid"}';
  next_board jsonb := jsonb_build_object('id', gen_random_uuid(), 'title','Round two',
    'sections', jsonb_build_array('A'), 'layout','rows');
  host jsonb;
  guest jsonb;
  other_room jsonb;
  first_board jsonb;
  second_board jsonb;
  snapshot jsonb;
  note jsonb := jsonb_build_object('id',gen_random_uuid(),'section',0,'color','yellow','message','Hi');
  placement jsonb := '{"x":-50.5,"y":103,"width":431}';
  upload jsonb := jsonb_build_object('id',gen_random_uuid(),'ratio',1.2,'alt','Park',
    'data',encode(decode('ffd8ffe000104a46494600010100000100010000ffd9','hex'),'base64'));
  photo jsonb;
  invalid jsonb;
  op text;
begin
  perform set_config('request.method', '', true);
  host := public.board_request('create', session_spec);
  snapshot := host->'board';
  assert snapshot->'focusVersion' = '0';
  assert snapshot->'focusBoardId' = snapshot #> '{boards,0,id}';
  first_board := jsonb_build_object('boardId', snapshot->'focusBoardId');
  assert snapshot #> '{boards,0,sections}' = '[
    {"title":"A","x":0,"y":0,"width":560},{"title":"B","x":588,"y":0,"width":560},
    {"title":"C","x":0,"y":396,"width":560}]';
  host := host - 'board';
  guest := public.board_request('join', host || '{"name":"Guest"}') - 'board';
  other_room := public.board_request('create', session_spec) - 'board';
  perform pg_temp.expect_error('create', session_spec || '{"layout":"unknown"}');
  perform pg_temp.expect_error('newBoard', host || next_board || '{"id":null}');
  perform pg_temp.expect_error('newBoard', host || next_board || '{"sections":[]}');
  perform pg_temp.expect_error('newBoard', host || next_board || '{"layout":"unknown"}');
  perform pg_temp.expect_error('newBoard', host || next_board || jsonb_build_object('title',repeat('x',51)));
  perform pg_temp.expect_error('newBoard', guest || next_board);

  snapshot := public.board_request('newBoard', host || next_board);
  assert jsonb_array_length(snapshot->'boards') = 2;
  assert snapshot->'focusBoardId' = next_board->'id' and snapshot->'focusVersion' = '1';
  assert snapshot #> '{boards,1,sections,0}' = '{"title":"A","x":0,"y":0,"width":1360}';
  assert public.board_request('newBoard', host || next_board) = snapshot;
  second_board := jsonb_build_object('boardId',next_board->'id');
  perform pg_temp.expect_error('focus', other_room || second_board);
  snapshot := public.board_request('focus', host || second_board);
  assert snapshot->'focusVersion' = '2' and snapshot->'revision' = '4';
  assert public.board_request('read', guest || '{"revision":4}') = '{"unchanged":true}';
  snapshot := public.board_request('focus', host || first_board);
  assert snapshot->'focusVersion' = '3' and snapshot->'focusBoardId' = first_board->'boardId';
  assert public.board_request('join', host || '{"name":"Late"}') #> '{board,focusBoardId}' = first_board->'boardId';

  snapshot := public.board_request('renameBoard', host || second_board || '{"title":"Ideas"}');
  assert snapshot #>> '{boards,1,title}' = 'Ideas';
  snapshot := public.board_request('renameSection', host || first_board || '{"section":1,"title":"Changed"}');
  assert snapshot->'sections' = '["A","Changed","C"]';
  snapshot := public.board_request('addSection', host || first_board || placement || '{"title":"D"}');
  assert snapshot->'sections' = '["A","Changed","C","D"]';
  assert snapshot #> '{boards,0,sections,3}' = placement || '{"title":"D"}';
  snapshot := public.board_request('layout', host || first_board || '{"layout":"columns"}');
  assert snapshot #> '{boards,0,sections,1}' = '{"title":"Changed","x":460,"y":0,"width":432}';
  snapshot := public.board_request('position', host || first_board || placement || '{"section":2}');
  assert snapshot #> '{boards,0,sections,2}' = placement || '{"title":"C"}';
  for invalid in select value from jsonb_array_elements('[
    {"section":5},{"section":"1"},{"imageId":null},{"x":1000001},{"y":-1000001},
    {"x":"1"},{"y":null},{"width":22},{"width":280.5},{"width":1601}
  ]') loop
    perform pg_temp.expect_error('position', host || first_board || placement || '{"section":1}' || invalid);
  end loop;
  perform pg_temp.expect_error('position', host || first_board || placement);
  perform pg_temp.expect_error('add', guest || second_board || note || '{"section":1}');
  perform pg_temp.expect_error('add', other_room || second_board || note);
  perform public.board_request('add', guest || second_board || note);
  snapshot := public.board_request('add', guest || note || jsonb_build_object('id',gen_random_uuid()));
  -- Successive writes can have the same timestamp on the local preview.
  assert snapshot->'notes' @> jsonb_build_array(second_board || jsonb_build_object('id',note->'id'), first_board);
  perform set_config('request.method', 'POST', true);
  assert jsonb_array_length(public.board_request('read', guest)->'notes') = 1;
  assert jsonb_array_length(public.board_request('read', guest || '{"clientVersion":2}')->'notes') = 2;
  perform set_config('request.method', '', true);

  upload := upload || second_board || placement;
  photo := jsonb_build_object('imageId', upload->'id');
  for invalid in select value from jsonb_array_elements('[
    {"ratio":0.09},{"ratio":11},{"ratio":"1"},{"alt":null},{"width":99},{"width":1801},
    {"data":false},{"data":"!!invalid"},{"data":"aGVsbG8="}
  ]') loop
    perform pg_temp.expect_error('addImage', host || upload || invalid);
  end loop;
  perform pg_temp.expect_error('addImage', host || upload || jsonb_build_object('data',repeat('a',900001)));
  perform pg_temp.expect_error('addImage', guest || upload);
  snapshot := public.board_request('addImage', host || upload);
  assert position((upload->>'data') in snapshot::text) = 0;
  assert snapshot #> '{boards,1,images,0}' = upload - 'data' - 'boardId';
  assert public.board_request('image', guest || second_board || photo) = jsonb_build_object('data',upload->'data');
  perform pg_temp.expect_error('image', other_room || second_board || photo);
  assert public.board_request('image', (guest - 'token') || second_board || photo)->>'code' = 'P0002';
  perform pg_temp.expect_error('image', guest || first_board || photo);
  perform pg_temp.expect_error('removeImage', host || first_board || photo);

  foreach op in array array['focus','renameBoard','renameSection','addSection','position','layout','removeImage'] loop
    perform pg_temp.expect_error(op, guest || second_board || placement ||
      '{"title":"Guess","section":0,"layout":"rows"}' || photo);
  end loop;
  snapshot := public.board_request('position', host || second_board || photo || placement || '{"width":1200}');
  assert snapshot #> '{boards,1,images,0,width}' = '1200';
  assert public.board_request('image', guest || second_board || photo)->'data' = upload->'data';
  snapshot := public.board_request('removeImage', host || second_board || photo);
  assert snapshot #> '{boards,1,images}' = '[]';
  perform pg_temp.expect_error('image', guest || second_board || photo);

  for i in 1..20 loop
    perform public.board_request('addImage', host || upload || jsonb_build_object('id',gen_random_uuid()));
  end loop;
  perform pg_temp.expect_error('addImage', host || upload);
  for i in 2..8 loop
    perform public.board_request('addSection', host || second_board || placement || '{"title":"Another"}');
  end loop;
  perform pg_temp.expect_error('addSection', host || second_board || placement || '{"title":"Too many"}');
  snapshot := public.board_request('layout', host || second_board || '{"layout":"rows"}');
  assert snapshot #> '{boards,1,sections,1,y}' = '224';
  assert snapshot #> '{boards,1,sections,2,y}' = '448';
  for i in 3..12 loop
    perform public.board_request('newBoard', host || next_board || jsonb_build_object('id',gen_random_uuid()));
  end loop;
  perform pg_temp.expect_error('newBoard', host || next_board || jsonb_build_object('id',gen_random_uuid()));
  perform public.board_request('end', host);
  perform public.board_request('end', other_room);
end;
$$;

-- Board appearance, per-member note permissions, and cursor topic isolation.
do $$
declare
  setup jsonb := '{"name":"Host","title":"Team","sections":["A","B"],"mode":"fixed","theme":"ocean"}';
  host jsonb;
  guest jsonb;
  peer jsonb;
  first_board jsonb;
  other_board jsonb := jsonb_build_object('boardId', gen_random_uuid());
  topic uuid;
  snapshot jsonb;
  upload jsonb := jsonb_build_object('id',gen_random_uuid(),'ratio',1.2,'alt','Park',
    'x',0,'y',0,'width',720,
    'data',encode(decode('ffd8ffe000104a46494600010100000100010000ffd9','hex'),'base64'));
  background jsonb := jsonb_build_object('backgroundId', upload->'id');
  settings jsonb := '{"mode":"fixed","theme":"cork"}';
  note jsonb := jsonb_build_object('id',gen_random_uuid(),'section',1,'color','pink','message','Try it');
  style jsonb := '{"font":"hand","paper":"lines","trim":"pin","sticker":"🌈"}';
  location jsonb := jsonb_build_object('id', note->'id', 'left', 0, 'top', 1);
  invalid jsonb;
begin
  perform set_config('request.method', 'POST', true);
  perform pg_temp.expect_error('create', setup || '{"theme":null}');
  perform pg_temp.expect_error('create', setup || '{"mode":"grid"}');
  host := public.board_request('create', setup);
  snapshot := host->'board';
  host := (host - 'board') || '{"clientVersion":2}';
  first_board := jsonb_build_object('boardId', snapshot #> '{boards,0,id}');
  topic := (snapshot #>> '{boards,0,cursorChannel}')::uuid;
  assert topic <> (first_board->>'boardId')::uuid;
  assert snapshot #> '{boards,0}' @> '{"mode":"fixed","theme":"ocean","backgroundId":null}';
  snapshot := public.board_request('read', host - 'token');
  assert snapshot->>'code' = 'P0002' and position(topic::text in snapshot::text) = 0;
  guest := public.board_request('join', jsonb_build_object('code', host->'code','name','Guest'));
  assert (guest #>> '{board,boards,0,cursorChannel}')::uuid = topic;
  guest := (guest - 'board') || '{"clientVersion":2}';
  peer := public.board_request('join', jsonb_build_object('code', host->'code','name','Other')) - 'board';

  snapshot := public.board_request('newBoard', host || (setup - 'theme' - 'mode') ||
    jsonb_build_object('id',other_board->'boardId','layout','columns'));
  assert snapshot #> '{boards,1}' @> '{"mode":"canvas","theme":"meadow","backgroundId":null}';
  assert (snapshot #>> '{boards,1,cursorChannel}')::uuid <> topic;
  assert snapshot #> '{boards,1,cursorChannel}' <> other_board->'boardId';
  snapshot := public.board_request('newBoard', host || setup ||
    jsonb_build_object('id',gen_random_uuid(),'layout','rows'));
  assert snapshot #> '{boards,2}' @> '{"mode":"fixed","theme":"ocean"}';
  perform pg_temp.expect_error('newBoard', host || setup ||
    jsonb_build_object('id',gen_random_uuid(),'layout','rows','theme','sea'));

  perform public.board_request('addImage', host || first_board || upload);
  perform pg_temp.expect_error('setTheme', guest || first_board || settings);
  perform pg_temp.expect_error('setTheme', host || other_board || settings || background);
  perform pg_temp.expect_error('setTheme', host || first_board || (settings - 'mode'));
  perform pg_temp.expect_error('setTheme', host || first_board || settings || '{"theme":"ink"}');
  snapshot := public.board_request('setTheme', host || first_board || settings || background);
  assert snapshot #> '{boards,0}' @> (settings || background);
  snapshot := public.board_request('setTheme', host || first_board || settings);
  assert snapshot #> '{boards,0,backgroundId}' = 'null'::jsonb;
  perform public.board_request('setTheme', host || first_board || settings || background);
  snapshot := public.board_request('setTheme', host || first_board || settings || '{"backgroundId":null}');
  assert snapshot #> '{boards,0,backgroundId}' = 'null'::jsonb;
  perform public.board_request('setTheme', host || first_board || settings || background);
  snapshot := public.board_request('removeImage', host || first_board || jsonb_build_object('imageId',upload->'id'));
  assert snapshot #> '{boards,0,backgroundId}' = 'null'::jsonb;

  perform pg_temp.expect_error('sectionTheme', guest || first_board || '{"section":1,"theme":"ocean"}');
  for invalid in select value from jsonb_array_elements('[
    {"section":-1,"theme":"ocean"},{"section":2,"theme":null},{"section":1,"theme":"sea"},{"section":1}
  ]') loop
    perform pg_temp.expect_error('sectionTheme', host || first_board || invalid);
  end loop;
  perform public.board_request('sectionTheme', host || first_board || '{"section":1,"theme":"cosmos"}');
  perform public.board_request('layout', host || first_board || '{"layout":"grid"}');
  snapshot := public.board_request('position', host || first_board || '{"section":1,"x":0,"y":0,"width":320}');
  assert snapshot #> '{boards,0,sections,1}' @> '{"title":"B","theme":"cosmos","width":320}';
  assert not (snapshot #> '{boards,0,sections,0}' ? 'theme');
  assert (snapshot #>> '{boards,0,cursorChannel}')::uuid = topic;
  snapshot := public.board_request('sectionTheme', host || first_board || '{"section":1,"theme":null}');
  assert not (snapshot #> '{boards,0,sections,1}' ? 'theme');

  perform pg_temp.expect_error('add', guest || note || '{"style":null}');
  perform pg_temp.expect_error('add', guest || note || jsonb_build_object('style',style - 'sticker'));
  snapshot := public.board_request('add', guest || note || jsonb_build_object('style',style));
  assert snapshot #> '{notes,0,style}' = style;
  assert not (snapshot #> '{notes,0}' ?| array['left','top']);
  for invalid in select value from jsonb_array_elements('[
    {"font":"script"},{"paper":"web"},{"trim":null},{"sticker":123},{"sticker":"123456789"},{"extra":1}
  ]') loop
    perform pg_temp.expect_error('edit', guest || note || jsonb_build_object('style',style || invalid));
  end loop;
  snapshot := public.board_request('edit', guest || note || '{"message":"Revised"}');
  assert snapshot #> '{notes,0,style}' = style;
  style := '{"font":"mono","paper":"grid","trim":"none","sticker":""}';
  snapshot := public.board_request('edit', guest || note || '{"message":"Revised"}' || jsonb_build_object('style',style));
  assert snapshot #> '{notes,0,style}' = style;
  perform pg_temp.expect_error('place', peer || location);
  perform pg_temp.expect_error('place', guest || (location - 'top'));
  for invalid in select value from jsonb_array_elements('[
    {"left":-0.0000001},{"top":1.0000001},{"left":"0"},{"top":null},{"left":false}
  ]') loop
    perform pg_temp.expect_error('place', guest || location || invalid);
  end loop;
  snapshot := public.board_request('place', guest || location);
  assert snapshot #> '{notes,0}' @> location;
  assert public.board_request('place', guest || location)->'revision' = snapshot->'revision';
  perform public.board_request('lock', host || '{"locked":true}');
  perform pg_temp.expect_error('place', guest || location || '{"left":0.25}');
  snapshot := public.board_request('place', host || location || '{"left":0.25,"top":0.75}');
  assert snapshot #> '{notes,0}' @> '{"left":0.25,"top":0.75,"section":1,"message":"Revised"}';
  assert snapshot #> '{notes,0,style}' = style;
  perform pg_temp.expect_error('edit', host || note);
  perform public.board_request('end', host);
end;
$$;

-- Each note has its own optional signature and drawing. Its author is server-assigned.
do $$
declare
  host jsonb;
  guest jsonb;
  post jsonb := jsonb_build_object('id',gen_random_uuid(),'section',0,'color','orange','message','Today');
  basic jsonb := '{"font":"round","paper":"plain","trim":"pin","sticker":"⭐"}';
  personal jsonb := basic || '{"font":"serif","avatar":23,"accent":7,"ink":5,"doodle":"001abffee;5abcd;"}';
  changed jsonb := basic || '{"avatar":0,"accent":0,"ink":0,"doodle":""}';
  longest text := '1' || repeat('11ff',254) || ';3ab01;';
  snapshot jsonb;
  invalid jsonb;
begin
  host := public.board_request('create', '{"title":"Ideas","name":"Host","sections":["A"]}') - 'board';
  guest := public.board_request('join', jsonb_build_object('code',host->'code','name','Kai')) - 'board';

  perform pg_temp.expect_error('add', guest || post || jsonb_build_object('style',basic || '{"avatar":24}'));
  snapshot := public.board_request('add', guest || post || '{"name":"Host"}' || jsonb_build_object('style',personal));
  assert snapshot #> '{notes,0,style}' = personal;
  assert snapshot #> '{notes,0}' @> '{"name":"Kai","mine":true}';
  perform pg_temp.expect_error('edit', host || post || '{"name":"Host"}' || jsonb_build_object('style',changed));
  snapshot := public.board_request('read', host);
  assert snapshot #> '{notes,0,style}' = personal;
  assert snapshot #> '{notes,0}' @> '{"name":"Kai","mine":false}';

  for invalid in select value from jsonb_array_elements('[
    {"avatar":-1},{"avatar":24},{"avatar":1.5},{"avatar":null},{"avatar":"3"},
    {"accent":-1},{"accent":8},{"accent":0.5},{"accent":false},{"accent":"1"},
    {"ink":-1},{"ink":6},{"ink":2.5},{"ink":null},{"ink":"4"},
    {"name":"Host"},{"doodle":false},{"doodle":null},{"doodle":"6ffff;"},
    {"doodle":"0ffff"},{"doodle":"5;"},{"doodle":"0f00;"},{"doodle":"1AAAA;"},
    {"doodle":"10f0f;3bbbb;;"},{"doodle":"4ffff;🌈"},{"doodle":"<svg/>"}
  ]') loop
    perform pg_temp.expect_error('edit', guest || post || jsonb_build_object('style',basic || invalid));
  end loop;
  assert length(longest) = 1024;
  perform pg_temp.expect_error('edit', guest || post ||
    jsonb_build_object('style',basic || jsonb_build_object('doodle',longest || '20000;')));
  snapshot := public.board_request('edit', guest || post ||
    jsonb_build_object('style',basic || jsonb_build_object('doodle',longest)));
  assert snapshot #>> '{notes,0,style,doodle}' = longest;
  snapshot := public.board_request('edit', guest || post || '{"name":"Someone else"}' || jsonb_build_object('style',changed));
  assert snapshot #> '{notes,0,style}' = changed;
  assert snapshot #>> '{notes,0,name}' = 'Kai';
  snapshot := public.board_request('edit', guest || post || '{"message":"Tomorrow"}');
  assert snapshot #> '{notes,0,style}' = changed;
  snapshot := public.board_request('edit', guest || post || jsonb_build_object('style',basic));
  assert snapshot #> '{notes,0,style}' = basic;
  perform public.board_request('end',host);
end;
$$;

-- Each of the five Voyage landmarks is a regular, stable feedback section.
do $$
declare
  settings jsonb := '{"mode":"fixed","theme":"voyage"}';
  setup jsonb := settings || '{"name":"Host","title":"Sailing","layout":"columns",
    "sections":["Anchor","Sun","Ship","Storm","Island"]}';
  extra jsonb := '{"title":"Extra","x":0,"y":0,"width":432}';
  host jsonb;
  guest jsonb;
  first_board jsonb;
  next_board jsonb := jsonb_build_object('id',gen_random_uuid());
  snapshot jsonb;
  notes jsonb;
begin
  perform pg_temp.expect_error('create', setup || '{"sections":["A","B","C","D"]}');
  host := public.board_request('create', setup);
  assert host #> '{board,boards,0}' @> settings;
  first_board := jsonb_build_object('boardId',host #> '{board,boards,0,id}');
  host := (host - 'board') || '{"clientVersion":2}';
  guest := public.board_request('join', jsonb_build_object('code',host->'code','name','Sam')) - 'board';
  for i in 0..4 loop
    snapshot := public.board_request('add', guest || first_board || jsonb_build_object(
      'id',gen_random_uuid(),'section',i,'color','yellow','message',setup->'sections'->i));
    assert snapshot->'notes' @> jsonb_build_array(jsonb_build_object('section',i,'message',setup->'sections'->i));
  end loop;
  perform pg_temp.expect_error('add', guest || first_board || jsonb_build_object(
    'id',gen_random_uuid(),'section',5,'color','yellow','message','Off the map'));
  perform pg_temp.expect_error('addSection', host || first_board || extra);
  perform pg_temp.expect_error('sectionTheme', host || first_board || '{"section":1,"theme":"voyage"}');
  snapshot := public.board_request('setTheme', host || first_board || '{"mode":"canvas","theme":"ocean"}');
  notes := snapshot->'notes';
  assert jsonb_array_length(notes) = 5;
  perform pg_temp.expect_error('setTheme', guest || first_board || settings);
  snapshot := public.board_request('setTheme', host || first_board || settings);
  assert snapshot #> '{boards,0}' @> settings and snapshot->'notes' = notes;

  perform pg_temp.expect_error('newBoard', host || setup || next_board || '{"sections":["A","B","C","D","E","F"]}');
  snapshot := public.board_request('newBoard', host || setup || next_board);
  assert snapshot #> '{boards,1}' @> settings and snapshot->'focusBoardId' = next_board->'id';
  perform public.board_request('setTheme', host || first_board || '{"mode":"fixed","theme":"meadow"}');
  perform public.board_request('addSection', host || first_board || extra);
  perform pg_temp.expect_error('setTheme', host || first_board || settings);
  snapshot := public.board_request('read', host);
  assert snapshot #>> '{boards,0,theme}' = 'meadow' and snapshot->'notes' = notes;
  assert jsonb_array_length(snapshot #> '{boards,0,sections}') = 6;
  perform public.board_request('end', host);
end;
$$;

reset role;
do $$
begin
  assert (select count(*) from retro_private.rooms) = 1; -- only BIG123
  assert (select count(*) from retro_private.members) = 250;
  assert (select count(*) from retro_private.notes) = 500;
  assert (select count(*) from retro_private.boards) = 1;
  assert not exists (select from retro_private.images);
end;
$$;
\ir freeform.sql
rollback;
