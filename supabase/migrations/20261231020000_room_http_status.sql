-- PostgREST otherwise reports the expected last poll after a session ends
-- as HTTP 500. Keep database exceptions for direct SQL clients and return
-- the same error body with HTTP 404 for missing rooms or memberships.
alter function public.board_request(text, jsonb) set schema retro_private;
alter function retro_private.board_request(text, jsonb) security invoker;
revoke all on function retro_private.board_request(text, jsonb) from anon;

create function public.board_request(action text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return retro_private.board_request(action, payload);
exception when no_data_found then
  if current_setting('request.method', true) is null then
    raise;
  end if;
  perform set_config('response.status', '404', true);
  return jsonb_build_object('code', sqlstate, 'message', sqlerrm);
end;
$$;
revoke all on function public.board_request(text, jsonb) from public;
grant execute on function public.board_request(text, jsonb) to anon;
