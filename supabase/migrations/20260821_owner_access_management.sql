create or replace function public.binder_is_access_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = 'owner@example.invalid';
$$;

revoke all on function public.binder_is_access_owner() from public;
grant execute on function public.binder_is_access_owner() to authenticated;

drop policy if exists "Admins manage access" on public.authorized_users;
drop policy if exists "Binder owner manages access" on public.authorized_users;
create policy "Binder owner manages access"
on public.authorized_users for all
to authenticated
using (public.binder_is_access_owner())
with check (
  public.binder_is_access_owner()
  and (
    lower(email) <> 'owner@example.invalid'
    or (role = 'admin' and active)
  )
);

revoke insert, update, delete on public.authorized_users from authenticated;
grant select, insert, update on public.authorized_users to authenticated;
