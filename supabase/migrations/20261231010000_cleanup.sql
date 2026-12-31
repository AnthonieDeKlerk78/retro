-- Hosted Postgres removes expired boards even when the app is idle.
-- Local PGlite has no scheduler and discards its database on shutdown.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('stickies-expiry', '*/10 * * * *',
      'delete from retro_private.rooms where expires_at <= now()');
  end if;
end;
$$;
