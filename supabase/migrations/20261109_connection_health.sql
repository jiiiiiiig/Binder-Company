-- Separately approved, optional readiness probe. Never reads an application/Auth/Storage row.
-- Does not replace any existing function, account, policy, role membership or credential.
begin;
do $$ begin
 if exists(select 1 from pg_proc where pronamespace='public'::regnamespace and proname='binder_connection_health_v1') then
  raise exception 'Readiness function already exists; review its definition before proceeding';
 end if;
end $$;
create function public.binder_connection_health_v1()
returns jsonb language sql stable security invoker set search_path='' as $$
 select '{"ready":true,"schemaVersion":1}'::jsonb;
$$;
revoke all on function public.binder_connection_health_v1() from public;
grant execute on function public.binder_connection_health_v1() to anon,authenticated;
notify pgrst,'reload schema';
commit;
