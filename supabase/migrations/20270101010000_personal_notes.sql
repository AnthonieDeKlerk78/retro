-- Keep the original style shape intact when a client omits personalization.
-- The member record remains the only source of the author's display name.
create or replace function retro_private.note_style(value jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(value) is distinct from 'object' then
    raise exception 'Choose a valid note style.';
  end if;
  if value - array['font','paper','trim','sticker','avatar','accent','ink','doodle'] <> '{}'::jsonb
     or coalesce(value->>'font','') not in ('hand','round','mono','serif')
     or coalesce(value->>'paper','') not in ('plain','lines','dots','grid')
     or coalesce(value->>'trim','') not in ('tape','pin','none')
     or jsonb_typeof(value->'sticker') is distinct from 'string'
     or char_length(value->>'sticker') > 8 then
    raise exception 'Choose a valid note style.';
  end if;

  if (value ? 'avatar' and (jsonb_typeof(value->'avatar') <> 'number'
                           or value->>'avatar' !~ '^([0-9]|1[0-9]|2[0-3])$'))
     or (value ? 'accent' and (jsonb_typeof(value->'accent') <> 'number'
                              or value->>'accent' !~ '^[0-7]$'))
     or (value ? 'ink' and (jsonb_typeof(value->'ink') <> 'number'
                           or value->>'ink' !~ '^[0-5]$')) then
    raise exception 'Choose a valid note style.';
  end if;

  -- A stroke is one palette index, one or more x/y byte pairs, then a terminator.
  if value ? 'doodle' then
    if jsonb_typeof(value->'doodle') <> 'string' or octet_length(value->>'doodle') > 1024 then
      raise exception 'Choose a valid drawing.';
    end if;
    if value->>'doodle' <> '' and (value->>'doodle') collate "C" !~ '^([0-5]([0-9a-f]{4})+;)+$' then
      raise exception 'Choose a valid drawing.';
    end if;
  end if;
  return value;
end;
$$;
