-- Compact notes occupy 112 x 94 pixels, with a little room on all sides.
-- Leave existing coordinates alone, including notes placed on the older grid.
-- The caller holds the room write lock while we assign empty positions.
create or replace function retro_private.place_free_notes(session_code text, target_board uuid)
returns void language plpgsql set search_path = '' as $$
declare
  pad_x constant integer := 5;
  pad_y constant integer := 6;
  slot_w constant integer := 112 + 2 * pad_x;
  slot_h constant integer := 94 + 2 * pad_y;
  rings integer;
  shown jsonb;
begin
  select case when mode = 'freeform' and guides->'visible' = 'true'::jsonb
              then guides->'labels' else '[]'::jsonb end into shown
    from retro_private.boards where room_code = session_code and id = target_board;

  -- An off-grid note can touch four slots. A 360 x 108 heading can touch
  -- four columns and three rows. Reserve enough candidates in either case.
  select ceil(sqrt((4 * count(*) + 12 * jsonb_array_length(shown)) / 24.0))::integer into rings
    from retro_private.notes where room_code = session_code and board_id = target_board;

  with occupied as (
    select (x - pad_x)::numeric / slot_w as col, (y - pad_y)::numeric / slot_h as row_num
    from retro_private.notes
    where room_code = session_code and board_id = target_board and x is not null
  ), open_slots as (
    select c, r
    from generate_series(-3 * rings, 3 * rings - 1) c
    cross join generate_series(-2 * rings, 2 * rings - 1) r
    where not exists (
      select from jsonb_to_recordset(shown) label(x int, y int)
      where slot_w * c < label.x + 180 and slot_w * (c + 1) > label.x - 180
        and slot_h * r < label.y + 54  and slot_h * (r + 1) > label.y - 54
    )
    except
    -- Use both neighbors for notes between grid lines, including negatives.
    select c, r
    from occupied
    cross join lateral (values (floor(col)::int), (ceil(col)::int)) cols(c)
    cross join lateral (values (floor(row_num)::int), (ceil(row_num)::int)) rows(r)
  ), ranked as (
    -- Expand a 16:9 rectangle from the origin, ranking each slot by when
    -- its center enters the rectangle. The first 96 fit in 1464 x 848.
    select slot_w * c + pad_x as x, slot_h * r + pad_y as y,
      row_number() over (
        order by greatest(9 * slot_w * abs(2*c+1), 16 * slot_h * abs(2*r+1)), r, c
      ) as slot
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
