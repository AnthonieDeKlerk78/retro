-- Included by rooms.sql inside its disposable transaction.
set local role anon;
set local request.method = 'POST';

-- A free-form sticky belongs to its author. Host moderation, locked rooms,
-- idempotent retries and personalized styles all work independently of pins.
do $$
declare
  setup jsonb := '{"name":"Host","title":"Open space","mode":"freeform"}';
  host jsonb := public.board_request('create', setup);
  guest jsonb;
  peer jsonb;
  target jsonb := jsonb_build_object('boardId', host #> '{board,boards,0,id}');
  note jsonb := jsonb_build_object('id', gen_random_uuid());
  style jsonb := '{"font":"serif","paper":"grid","trim":"pin","sticker":"🌈",
    "ink":2,"avatar":23,"accent":7,"doodle":"0ff00;"}';
  post jsonb := note || jsonb_build_object('style', style) || '{"message":"Launch","color":"blue"}';
  moved jsonb := note || '{"x":1000000,"y":-1000000}';
  invalid jsonb;
  snapshot jsonb;
begin
  assert host #> '{board,boards,0}' @> '{"mode":"freeform","theme":"blank","sections":[{"title":"Notes"}]}';
  host := (host - 'board') || '{"clientVersion":2}';
  guest := public.board_request('join', jsonb_build_object('code',host->'code','name','Kai')) - 'board';
  peer := public.board_request('join', jsonb_build_object('code',host->'code','name','Sam')) - 'board';
  perform pg_temp.expect_error('create', setup || '{"mode":"canvas","theme":"blank","sections":["A"]}');
  perform pg_temp.expect_error('sectionTheme', host || target || '{"theme":"blank","section":0}');
  perform pg_temp.expect_error('setTheme', host || target || '{"mode":"fixed","theme":"blank"}');
  perform pg_temp.expect_error('setTheme', peer || target || '{"mode":"freeform","theme":"ocean"}');

  for invalid in select value from jsonb_array_elements('[
    {"x":1},{"y":1},{"x":0.5,"y":1},{"x":1,"y":-0.5},{"x":0,"y":null},
    {"x":"5","y":1},{"x":1000001,"y":1},{"x":1,"y":-1000001}
  ]') loop
    perform pg_temp.expect_error('add', guest || post || invalid);
  end loop;
  snapshot := public.board_request('add', guest || post);
  assert snapshot #> '{notes,0}' @> (post || '{"name":"Kai","section":0,"x":-232,"y":-199,"mine":true}');
  perform pg_temp.expect_error('moveNote', guest || note);
  perform pg_temp.expect_error('moveNote', guest || moved || '{"x":false}');
  perform pg_temp.expect_error('moveNote', guest || moved || '{"y":-1000001}');
  perform pg_temp.expect_error('moveNote', guest || moved || jsonb_build_object('id',gen_random_uuid()));
  perform pg_temp.expect_error('moveNote', peer || moved);
  assert public.board_request('moveNote', (guest - 'token') || moved)->>'code' = 'P0002';

  snapshot := public.board_request('moveNote', guest || moved);
  assert snapshot #> '{notes,0}' @> (post || moved);
  assert public.board_request('moveNote', guest || moved) = snapshot;
  assert public.board_request('add', guest || post) = snapshot;
  snapshot := public.board_request('read', host);
  assert snapshot #> '{notes,0}' @> (post || moved || '{"mine":false}');
  perform public.board_request('lock', host || '{"locked":true}');
  perform pg_temp.expect_error('moveNote', guest || moved || '{"x":7}');
  snapshot := public.board_request('moveNote', host || note || '{"x":-1000000,"y":1000000}');
  assert snapshot #> '{notes,0}' @> (post || '{"x":-1000000,"y":1000000}');
  perform public.board_request('end', host);
end;
$$;

-- Toggling an existing board keeps each section, pin, and free position.
do $$
declare
  setup jsonb := '{"name":"Host","title":"Retro","mode":"fixed","theme":"ocean","sections":["A","B"]}';
  host jsonb := public.board_request('create', setup);
  target jsonb := jsonb_build_object('boardId', host #> '{board,boards,0,id}');
  sections jsonb := host #> '{board,boards,0,sections}';
  voyage jsonb := '{"theme":"voyage","mode":"freeform"}';
  next_id uuid := gen_random_uuid();
  post jsonb := '{"color":"pink","message":"Hi","section":1}';
  note jsonb := jsonb_build_object('id',gen_random_uuid());
  snapshot jsonb;
  saved jsonb;
begin
  host := (host - 'board') || '{"clientVersion":2}';
  perform pg_temp.expect_error('add', host || note || post || '{"x":1,"y":1}');
  perform public.board_request('add', host || note || post);
  perform public.board_request('place', host || note || '{"left":0.3,"top":1}');
  snapshot := public.board_request('newBoard', host || voyage ||
    jsonb_build_object('title','Open sea','id',next_id,'sections','[]'::jsonb));
  assert snapshot #> '{boards,1}' @> (voyage || '{"sections":[{"title":"Notes"}]}');
  -- The note's actual board determines permission, even if a client sends a different board ID.
  perform pg_temp.expect_error('moveNote', host || note || jsonb_build_object('boardId',next_id,'x',1,'y',1));
  snapshot := public.board_request('setTheme', host || target || voyage);
  assert snapshot #> '{boards,0,sections}' = sections;
  assert snapshot #> '{notes,0}' @> (note || post || '{"left":0.3,"top":1,"x":-232,"y":-199}');
  snapshot := public.board_request('moveNote', host || note || '{"x":-111,"y":-93}');
  saved := snapshot #> '{notes,0}';
  perform pg_temp.expect_error('setTheme', host || target || '{"mode":"fixed","theme":"voyage"}');
  perform public.board_request('setTheme', host || target || '{"mode":"fixed","theme":"cork"}');
  perform pg_temp.expect_error('moveNote', host || note || '{"x":2,"y":3}');
  perform public.board_request('add', host || post || jsonb_build_object('id',gen_random_uuid()));
  snapshot := public.board_request('setTheme', host || target || '{"mode":"freeform","theme":"blank"}');
  assert snapshot #> '{boards,0,sections}' = sections and snapshot->'notes' @> jsonb_build_array(saved);
  assert snapshot->'notes' @> '[{"x":-474,"y":-199}]';
  snapshot := public.board_request('add', host || (post - 'section') ||
    jsonb_build_object('id',gen_random_uuid(),'boardId',next_id,'x',-100,'y',30));
  assert snapshot->'notes' @> '[{"section":0,"x":-100,"y":30}]';
  perform public.board_request('end', host);
end;
$$;

-- Writes from 16 members are serialized by board_request's room lock.
-- Verify the first 24 fit the central rectangle and later rounds grow outwards.
do $$
declare
  host jsonb := public.board_request('create','{"name":"Host","title":"Team","mode":"freeform"}') - 'board';
  guests jsonb[];
  snapshot jsonb;
begin
  for i in 1..16 loop
    guests[i] := public.board_request('join',jsonb_build_object('code',host->'code','name','Guest ' || i)) - 'board';
  end loop;
  for i in 1..64 loop
    snapshot := public.board_request('add', guests[1 + (i - 1) % 16] ||
      jsonb_build_object('id',gen_random_uuid(),'message','Idea ' || i,'color','green'));
    if i = 24 then
      assert (select min(x) = -716 and max(x) = 494 and min(y) = -411 and max(y) = 225
              from jsonb_to_recordset(snapshot->'notes') as n(x int,y int));
    end if;
  end loop;
  assert public.board_request('read', guests[16]) = snapshot;
  assert (select count(distinct name) = 16 and count(distinct (x,y)) = 64 and count(x + y) = 64
          from jsonb_to_recordset(snapshot->'notes') as n(name text,x int,y int));
  assert not exists (
    with notes as (select * from jsonb_to_recordset(snapshot->'notes') as n(id uuid,x int,y int))
    select from notes a join notes b on a.id < b.id and abs(a.x-b.x) < 222 and abs(a.y-b.y) < 186
  );
  perform public.board_request('end', host);
end;
$$;

-- The seeded room is already at the 500-note session limit. Converting
-- it should position all existing notes in one operation.
do $$
declare
  host jsonb := '{"code":"BIG123","token":"11111111-1111-1111-1111-111111111111","clientVersion":2}';
  snapshot jsonb := public.board_request('read', host);
begin
  snapshot := public.board_request('setTheme', host || '{"mode":"freeform","theme":"blank"}' ||
    jsonb_build_object('boardId',snapshot #> '{boards,0,id}'));
  assert (select count(distinct (x,y)) = 500 and count(x + y) = 500
          from jsonb_to_recordset(snapshot->'notes') as n(x int,y int));
end;
$$;
reset role;
