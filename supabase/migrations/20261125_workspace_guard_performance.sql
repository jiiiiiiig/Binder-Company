-- Forward-only performance repair. Same write protection; no stored row is rewritten.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $review$ begin
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.binder_guard_workspace_write_v1()') and not prosecdef
  and md5(replace(prosrc,E'\r\n',E'\n')) in ('7c264183fcf102162c5c882586a59184','2679bf9e954980b68b4a2509b955cdac')) then
  raise exception 'Unrecognized workspace guard requires separate review';end if;
end $review$;
create or replace function public.binder_guard_workspace_write_v1()
returns trigger language plpgsql security invoker set search_path='' as $$
declare prior jsonb; incoming jsonb; head jsonb; tail jsonb; old_project jsonb; next_project jsonb;
 employees jsonb; old_projects jsonb; next_projects jsonb; revisions jsonb;
 project_id text; field text; old_value jsonb; next_value jsonb; event_time timestamptz;
begin
 if current_user not in ('authenticated','anon') then return new;end if;
 -- Extract each section once. Re-reading a large toasted payload for every project
 -- repeatedly decompresses the entire history and can exhaust the API deadline.
 employees:=new.payload->'employees';next_projects:=new.payload->'projects';
 old_projects:=old.payload->'projects';
 prior:=coalesce(old.payload->'history','[]'::jsonb);incoming:=new.payload->'history';
 if jsonb_typeof(employees) is distinct from 'array' or jsonb_typeof(next_projects) is distinct from 'array' then raise exception 'Workspace identity arrays required' using errcode='PT422';end if;
 if exists(select 1 from jsonb_array_elements(employees||next_projects) item where jsonb_typeof(item->'id') is distinct from 'string' or nullif(item->>'id','') is null)
  or (select count(distinct item->>'id') from jsonb_array_elements(employees) item)<>jsonb_array_length(employees)
  or (select count(distinct item->>'id') from jsonb_array_elements(next_projects) item)<>jsonb_array_length(next_projects) then
  raise exception 'Duplicate or missing workspace identities rejected' using errcode='PT422';end if;
 if auth.uid() is null or not public.binder_has_role(array['admin','editor']) or new.updated_by is distinct from auth.uid() then
  raise exception 'Workspace write identity rejected' using errcode='PT403';end if;
 if new.updated_at<=old.updated_at then
  raise exception 'Workspace version changed; retain draft and compare again' using errcode='PT409';end if;
 if jsonb_typeof(prior)<>'array' then raise exception 'Workspace history shape rejected' using errcode='PT422';end if;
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
 exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Workspace revision time rejected' using errcode='PT422';end;
 if event_time is distinct from new.updated_at then raise exception 'Workspace revision time differs' using errcode='PT422';end if;
 select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into tail
  from jsonb_array_elements(prior) with ordinality item(value,ord) where ord<=499;
 if (incoming-0) is distinct from tail then raise exception 'Workspace history version changed; existing revisions cannot be replaced' using errcode='PT409';end if;
 revisions:=head->'revisions';
 if jsonb_typeof(revisions) is distinct from 'array' or jsonb_typeof(old_projects) is distinct from 'array' then
  raise exception 'Project revision structure rejected' using errcode='PT422';end if;
 -- One join over cached project arrays instead of repeatedly opening OLD/NEW.payload.
 for old_project,next_project in
  select a.value,b.value from jsonb_array_elements(old_projects) a
   full join jsonb_array_elements(next_projects) b on a.value->>'id'=b.value->>'id'
 loop
  project_id:=coalesce(next_project->>'id',old_project->>'id');
  foreach field in array array['name','number'] loop
   old_value:=coalesce(nullif(old_project->field,'""'::jsonb),'null'::jsonb);
   next_value:=coalesce(nullif(next_project->field,'""'::jsonb),'null'::jsonb);
   if old_value is distinct from next_value and not exists(
    select 1 from jsonb_array_elements(revisions) item
     cross join lateral jsonb_array_elements(case when jsonb_typeof(item->'changes')='array' then item->'changes' else '[]'::jsonb end) change
    where item->>'group'='project-info' and item->>'projectId'=project_id
     and change->>'field'=field and change->'before'=old_value and change->'after'=next_value
   ) then raise exception 'Changed project fields require matching before and after revisions' using errcode='PT422';end if;
  end loop;
 end loop;
 return new;
end $$;
revoke all on function public.binder_guard_workspace_write_v1() from public,anon,authenticated;
commit;
