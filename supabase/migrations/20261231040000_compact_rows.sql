-- The horizontal sections start at 190 px tall. Leave a 34 px gap.
-- This applies when choosing Rows and keeps existing manual placements.
create or replace function retro_private.arrange(headings jsonb, layout text)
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
      'y', case layout when 'columns' then 0 when 'grid' then (i / 2) * 396 else i * 224 end,
      'width', case layout when 'columns' then 432 when 'grid' then 560 else 1360 end
    ) order by i)
    from (select value heading, ordinality - 1 i
          from jsonb_array_elements(headings) with ordinality) as items
  );
end;
$$;
