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
drop policy if exists "Binder owner reads access" on public.authorized_users;
drop policy if exists "Binder owner inserts access" on public.authorized_users;
drop policy if exists "Binder owner updates access" on public.authorized_users;
drop policy if exists "Binder owner deletes access" on public.authorized_users;

create policy "Binder owner reads access"
on public.authorized_users for select
to authenticated
using (public.binder_is_access_owner());

create policy "Binder owner inserts access"
on public.authorized_users for insert
to authenticated
with check (
  public.binder_is_access_owner()
  and (
    lower(email) <> 'owner@example.invalid'
    or (role = 'admin' and active)
  )
);

create policy "Binder owner updates access"
on public.authorized_users for update
to authenticated
using (public.binder_is_access_owner())
with check (
  public.binder_is_access_owner()
  and (
    lower(email) <> 'owner@example.invalid'
    or (role = 'admin' and active)
  )
);

create policy "Binder owner deletes access"
on public.authorized_users for delete
to authenticated
using (
  public.binder_is_access_owner()
  and lower(email) <> 'owner@example.invalid'
);

revoke insert, update, delete on public.authorized_users from authenticated;
grant select, insert, update, delete on public.authorized_users to authenticated;
