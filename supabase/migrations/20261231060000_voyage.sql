-- Voyage has one shared backdrop, with one section for each landmark.
alter table retro_private.boards
  drop constraint boards_theme_check,
  add constraint boards_theme_check check (theme in ('meadow','ocean','cosmos','cork','voyage'));

-- Extend only the board-level allowlist in the previous migration's private
-- dispatcher. Fail the migration if that validation has changed unexpectedly.
do $migration$
declare
  dispatcher text := pg_get_functiondef('retro_private.board_request(text,jsonb)'::regprocedure);
  original text := $old$coalesce(payload->>'theme','') not in ('meadow','ocean','cosmos','cork')$old$;
  extended text := original || $new$
     and (action = 'sectionTheme' or payload->>'theme' is distinct from 'voyage')$new$;
begin
  if strpos(dispatcher, original) = 0 then
    raise exception 'Expected the creative board theme validation.';
  end if;
  execute replace(dispatcher, original, extended);
end;
$migration$;

-- Validate the final row under the existing room lock. This covers creation,
-- applying the theme to an existing board and attempts to add a sixth section.
create function retro_private.check_voyage_sections()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.theme = 'voyage' and jsonb_array_length(new.sections) <> 5 then
    raise exception 'Voyage needs exactly five sections. Choose another theme to change the number of sections.';
  end if;
  return new;
end;
$$;

create trigger voyage_sections
before insert or update of theme, sections on retro_private.boards
for each row execute function retro_private.check_voyage_sections();
