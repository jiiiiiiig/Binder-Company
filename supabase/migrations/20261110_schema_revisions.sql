-- A forward-looking local schema journal. Never invent entries for historical migrations.
begin;
create table if not exists public.binder_schema_revisions(
 version text primary key,
 source_sha256 text not null check(source_sha256~'^[a-f0-9]{64}$'),
 applied_at timestamptz not null default now(),
 note text not null
);
alter table public.binder_schema_revisions enable row level security;
revoke all on public.binder_schema_revisions from public,anon,authenticated;
commit;
