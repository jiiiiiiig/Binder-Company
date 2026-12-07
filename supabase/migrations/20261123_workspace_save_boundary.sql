-- Approved forward migration. Run separately from application deployment.
-- Metadata-only change; no existing payload, membership, history or file is rewritten.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $guard$ begin
 if to_regclass('public.app_state') is null then raise exception 'Workspace table required';end if;
 if exists(select 1 from pg_proc where oid=to_regprocedure('public.binder_guard_workspace_write_v1()') and (prosecdef or md5(replace(prosrc,E'\r\n',E'\n'))<>'7c264183fcf102162c5c882586a59184')) then raise exception 'Unrecognized workspace guard requires separate review';end if;
end $guard$;

create or replace function public.binder_guard_workspace_write_v1()
returns trigger language plpgsql security invoker set search_path='' as $$
declare prior jsonb; incoming jsonb; head jsonb; tail jsonb; old_project jsonb; next_project jsonb;
 project_id text; field text; old_value jsonb; next_value jsonb; event_time timestamptz;
begin
 -- Privileged maintenance remains separate. Browser roles must pass every check.
 if current_user not in ('authenticated','anon') then return new;end if;
 if jsonb_typeof(new.payload->'employees') is distinct from 'array' or jsonb_typeof(new.payload->'projects') is distinct from 'array' then raise exception 'Workspace identity arrays required' using errcode='PT422';end if;
 if exists(select 1 from jsonb_array_elements((new.payload->'employees')||(new.payload->'projects')) item where jsonb_typeof(item->'id') is distinct from 'string' or nullif(item->>'id','') is null)
  or (select count(distinct item->>'id') from jsonb_array_elements(new.payload->'employees') item)<>jsonb_array_length(new.payload->'employees')
  or (select count(distinct item->>'id') from jsonb_array_elements(new.payload->'projects') item)<>jsonb_array_length(new.payload->'projects') then
  raise exception 'Duplicate or missing workspace identities rejected' using errcode='PT422';end if;
 if auth.uid() is null or not public.binder_has_role(array['admin','editor']) or new.updated_by is distinct from auth.uid() then
  raise exception 'Workspace write identity rejected' using errcode='PT403';end if;
 if new.updated_at<=old.updated_at then
  raise exception 'Workspace version changed; retain draft and compare again' using errcode='PT409';end if;
 prior:=coalesce(old.payload->'history','[]'::jsonb);incoming:=new.payload->'history';
 if jsonb_typeof(prior)<>'array' then
  raise exception 'Workspace history shape rejected' using errcode='PT422';end if;
 if jsonb_typeof(incoming) is distinct from 'array' or jsonb_array_length(incoming)=0 then
  raise exception 'Updated workspace client required; draft was not saved' using errcode='PT412';end if;
 if jsonb_array_length(incoming)<>least(jsonb_array_length(prior)+1,500) then
  raise exception 'Workspace history version changed; retain draft and compare again' using errcode='PT409';end if;
 head:=incoming->0;
 if jsonb_typeof(head) is distinct from 'object' or nullif(head->>'id','') is null or length(head->>'id')>160
  or head->>'actorId' is distinct from auth.uid()::text
  or exists(select 1 from jsonb_array_elements(prior) item where item->>'id'=head->>'id') then
  raise exception 'Workspace revision identity rejected' using errcode='PT422';end if;
 if coalesce(head->>'updatedAt','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' then
  raise exception 'Workspace revision time rejected' using errcode='PT422';end if;
 begin event_time:=(head->>'updatedAt')::timestamptz;
 exception when invalid_datetime_format or datetime_field_overflow then
  raise exception 'Workspace revision time rejected' using errcode='PT422';end;
 if event_time is distinct from new.updated_at then raise exception 'Workspace revision time differs' using errcode='PT422';end if;
 select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into tail
  from jsonb_array_elements(prior) with ordinality item(value,ord) where ord<=499;
 if (incoming-0) is distinct from tail then raise exception 'Workspace history version changed; existing revisions cannot be replaced' using errcode='PT409';end if;
 if jsonb_typeof(head->'revisions') is distinct from 'array' or jsonb_typeof(old.payload->'projects') is distinct from 'array' or jsonb_typeof(new.payload->'projects') is distinct from 'array' then
  raise exception 'Project revision structure rejected' using errcode='PT422';end if;
 for project_id in select distinct value->>'id' from jsonb_array_elements((old.payload->'projects')||(new.payload->'projects')) loop
  select value into old_project from jsonb_array_elements(old.payload->'projects') where value->>'id'=project_id;
  select value into next_project from jsonb_array_elements(new.payload->'projects') where value->>'id'=project_id;
  foreach field in array array['name','number'] loop
   old_value:=coalesce(nullif(old_project->field,'""'::jsonb),'null'::jsonb);
   next_value:=coalesce(nullif(next_project->field,'""'::jsonb),'null'::jsonb);
   if old_value is distinct from next_value and not exists(
    select 1 from jsonb_array_elements(head->'revisions') item
     cross join lateral jsonb_array_elements(case when jsonb_typeof(item->'changes')='array' then item->'changes' else '[]'::jsonb end) change
    where item->>'group'='project-info' and item->>'projectId'=project_id
     and change->>'field'=field and change->'before'=old_value and change->'after'=next_value
   ) then raise exception 'Changed project fields require matching before and after revisions' using errcode='PT422';end if;
  end loop;
 end loop;
 return new;
end $$;
revoke all on function public.binder_guard_workspace_write_v1() from public,anon,authenticated;
do $guard$ begin
 if exists(select 1 from pg_trigger where tgrelid='public.app_state'::regclass and tgname='binder_workspace_write_guard_v1' and (tgfoid<>'public.binder_guard_workspace_write_v1()'::regprocedure or tgenabled<>'O' or tgtype<>19 or tgqual is not null or tgnargs<>0 or tgattr::text<>'' or tgconstraint<>0)) then raise exception 'Unexpected workspace trigger';end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.app_state'::regclass and tgname='binder_workspace_write_guard_v1') then
  create trigger binder_workspace_write_guard_v1 before update on public.app_state for each row execute function public.binder_guard_workspace_write_v1();end if;
end $guard$;
notify pgrst,'reload schema';
commit;
