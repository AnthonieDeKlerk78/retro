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

-- Labels are host-controlled decoration. Their placement is independent
-- of real sections, and switching layouts does not destroy the settings.
do $$
declare
  setup jsonb := '{"name":"Host","title":"Journey","mode":"freeform","theme":"voyage",
    "sections":["A","B"],"guides":{"visible":true,"labels":[
      {"title":"  Dreams  ","x":0,"y":0},{"title":"Island","x":1000000,"y":-1000000}]}}';
  guides jsonb := jsonb_set(setup->'guides','{labels,0,title}','"Dreams"');
  hidden jsonb := '{"visible":false,"labels":[{"title":"Try this","x":83,"y":200}]}';
  host jsonb := public.board_request('create',setup);
  target jsonb := jsonb_build_object('boardId',host #> '{board,boards,0,id}');
  guest jsonb;
  first_sections jsonb := host #> '{board,boards,0,sections}';
  theme jsonb := target || '{"mode":"freeform","theme":"voyage"}';
  toggle jsonb := theme || jsonb_build_object('guides',hidden);
  other jsonb := jsonb_build_object('id',gen_random_uuid(),'mode','freeform','title','Other','guides',guides);
  note jsonb := jsonb_build_object('id',gen_random_uuid(),'message','Imagine','color','yellow');
  snapshot jsonb;
  saved_notes jsonb;
  revision jsonb;
begin
  assert host #> '{board,boards,0,guides}' = guides;
  host := (host - 'board') || '{"clientVersion":2}';
  guest := public.board_request('join', jsonb_build_object('code',host->'code','name','Kai'));
  assert guest #> '{board,boards,0,guides}' = guides;
  guest := guest - 'board';
  perform pg_temp.expect_error('setTheme', guest || toggle);
  perform pg_temp.expect_error('newBoard', guest || other);
  perform pg_temp.expect_error('setTheme', host || toggle || '{"mode":"fixed","theme":"cork"}');
  perform pg_temp.expect_error('newBoard', host || other || '{"mode":"canvas","layout":"rows","sections":["A"]}');
  perform pg_temp.expect_error('add', host || note || toggle);

  snapshot := public.board_request('add', guest || note);
  assert snapshot #> '{boards,0,guides}' = guides;
  assert snapshot #> '{notes,0}' @> '{"section":0,"x":-474,"y":-199}';
  snapshot := public.board_request('moveNote', guest || note || '{"x":-111,"y":-93}');
  assert snapshot #> '{notes,0}' @> '{"x":-111,"y":-93}';
  snapshot := public.board_request('add', host || note || '{"x":0,"y":0}' ||
    jsonb_build_object('id',gen_random_uuid()));
  assert snapshot->'notes' @> '[{"x":0,"y":0}]';
  saved_notes := snapshot->'notes';
  revision := snapshot->'revision';
  snapshot := public.board_request('setTheme', host || toggle);
  assert snapshot->'notes' = saved_notes and snapshot #> '{boards,0,sections}' = first_sections;
  assert snapshot #> '{boards,0,guides}' = hidden and snapshot->'revision' > revision;
  assert public.board_request('read', guest || jsonb_build_object('revision',revision)) #> '{boards,0,guides}' = hidden;
  assert public.board_request('read', host || jsonb_build_object('revision',snapshot->'revision')) = '{"unchanged":true}';
  perform public.board_request('setTheme', host || target || '{"mode":"fixed","theme":"meadow"}');
  snapshot := public.board_request('setTheme', host || theme);
  assert snapshot #> '{boards,0,guides}' = hidden and snapshot->'notes' = saved_notes;
  assert snapshot #> '{boards,0,sections}' = first_sections and snapshot->'sections' = setup->'sections';

  snapshot := public.board_request('newBoard', host || other);
  assert snapshot #> '{boards,1,guides}' = guides and snapshot #> '{boards,0,guides}' = hidden;
  assert public.board_request('newBoard', host || other || jsonb_build_object('guides',hidden)) = snapshot;
  snapshot := public.board_request('newBoard', host || (other - 'guides') || jsonb_build_object('id',gen_random_uuid()));
  assert not (snapshot #> '{boards,2}' ? 'guides');
  perform public.board_request('end',host);
end;
$$;

do $$
declare
  setup jsonb := '{"name":"Host","title":"Journey","mode":"freeform"}';
  label jsonb := '{"title":"Sun","x":0,"y":0}';
  settings jsonb := jsonb_build_object('visible',true,'labels',jsonb_build_array(label));
  invalid jsonb;
begin
  perform pg_temp.expect_error('create', setup || '{"mode":"canvas","sections":["A"]}' ||
    jsonb_build_object('guides',settings));
  for invalid in select value from jsonb_array_elements('[
    null, false, [], {}, {"visible":true}, {"labels":[]}, {"visible":1,"labels":[]},
    {"visible":false,"labels":null}, {"visible":true,"labels":[]}, {"visible":false,"labels":[null]}
  ]') loop
    perform pg_temp.expect_error('create', setup || jsonb_build_object('guides',invalid));
  end loop;
  perform pg_temp.expect_error('create', setup || jsonb_build_object('guides',settings || '{"visible":"true"}'));
  perform pg_temp.expect_error('create', setup || jsonb_build_object('guides',settings || '{"width":20}'));
  perform pg_temp.expect_error('create', setup || jsonb_build_object('guides',
    jsonb_set(settings,'{labels}',(select jsonb_agg(label) from generate_series(1,9)))));
  for invalid in select value from jsonb_array_elements('[
    {"title":""},{"title":" "},{"title":2},{"x":null},{"y":false},
    {"x":1.5},{"y":"9"},{"x":1000001},{"y":-1000001},{"section":0}
  ]') loop
    perform pg_temp.expect_error('create', setup || jsonb_build_object('guides',
      jsonb_set(settings,'{labels,0}',label || invalid)));
  end loop;
  perform pg_temp.expect_error('create', setup || jsonb_build_object('guides',
    jsonb_set(settings,'{labels,0,title}',to_jsonb(repeat('x',41)))));
end;
$$;

-- Eight labels cover 48 slots, including all 24 in the initial rectangle.
-- Automatic placement must expand, but toggling never moves existing notes.
do $$
declare
  labels jsonb := (select jsonb_agg(jsonb_build_object('title','Guide','x',x,'y',y))
    from generate_series(-1089,1089,726) x cross join generate_series(-212,212,424) y);
  guides jsonb := jsonb_build_object('visible',true,'labels',labels);
  host jsonb := public.board_request('create', '{"name":"Host","title":"Space","mode":"freeform"}'::jsonb
    || jsonb_build_object('guides',guides));
  theme jsonb := jsonb_build_object('boardId',host #> '{board,boards,0,id}','mode','freeform','theme','blank');
  post jsonb := '{"message":"Hi","color":"green"}';
  snapshot jsonb;
  saved_notes jsonb;
begin
  host := host - 'board';
  for i in 1..32 loop
    snapshot := public.board_request('add',host || post || jsonb_build_object('id',gen_random_uuid()));
  end loop;
  assert (select count(distinct (x,y)) = 32 and count(x+y) = 32
    from jsonb_to_recordset(snapshot->'notes') as n(x int,y int));
  assert not exists (
    select from jsonb_to_recordset(snapshot->'notes') as n(x int,y int)
    join jsonb_to_recordset(labels) as l(x int,y int)
      on n.x < l.x+180 and n.x+222 > l.x-180 and n.y < l.y+54 and n.y+186 > l.y-54
  );
  saved_notes := snapshot->'notes';
  snapshot := public.board_request('setTheme',host || theme || jsonb_build_object('guides',guides || '{"visible":false}'));
  assert snapshot->'notes' = saved_notes;
  snapshot := public.board_request('add',host || post || jsonb_build_object('id',gen_random_uuid()));
  assert snapshot->'notes' @> '[{"x":-232,"y":-199}]';
  saved_notes := snapshot->'notes';
  snapshot := public.board_request('setTheme',host || theme || jsonb_build_object('guides',guides));
  assert snapshot->'notes' = saved_notes;
  perform public.board_request('end',host);
end;
$$;
reset role;
