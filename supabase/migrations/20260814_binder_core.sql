create table if not exists public.authorized_users (
  email text primary key,
  display_name text,
  role text not null default 'viewer' check (role in ('admin', 'editor', 'viewer')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.app_state (
  id integer primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.authorized_users enable row level security;
alter table public.app_state enable row level security;

create or replace function public.binder_has_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.authorized_users u
    where lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and u.active
      and u.role = any(allowed_roles)
  );
$$;

revoke all on function public.binder_has_role(text[]) from public;
grant execute on function public.binder_has_role(text[]) to authenticated;

drop policy if exists "Users can read their own access" on public.authorized_users;
create policy "Users can read their own access"
on public.authorized_users for select
to authenticated
using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

drop policy if exists "Admins manage access" on public.authorized_users;
create policy "Admins manage access"
on public.authorized_users for all
to authenticated
using (public.binder_has_role(array['admin']))
with check (public.binder_has_role(array['admin']));

drop policy if exists "Authorized users read Binder" on public.app_state;
create policy "Authorized users read Binder"
on public.app_state for select
to authenticated
using (public.binder_has_role(array['admin', 'editor', 'viewer']));

drop policy if exists "Editors save Binder" on public.app_state;
create policy "Editors save Binder"
on public.app_state for insert
to authenticated
with check (public.binder_has_role(array['admin', 'editor']));

drop policy if exists "Editors update Binder" on public.app_state;
create policy "Editors update Binder"
on public.app_state for update
to authenticated
using (public.binder_has_role(array['admin', 'editor']))
with check (public.binder_has_role(array['admin', 'editor']));

revoke all on public.authorized_users from anon;
revoke all on public.app_state from anon;
grant select on public.authorized_users to authenticated;
grant select, insert, update on public.app_state to authenticated;

-- Environment membership is provisioned separately; no application users are seeded here.
