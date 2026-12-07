-- Additive migration. Existing app_state and employee/salary data are not rewritten.
-- No original PDF, storage bucket, URL, or byte payload is accepted by this API.
begin;
create table if not exists public.hr_insurance_documents (
  id uuid primary key default gen_random_uuid(),
  month text not null check (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  insurance_type text not null check (insurance_type in ('health','pension','employment','accident')),
  version integer not null check (version > 0),
  source_hash text not null check (source_hash ~ '^[a-f0-9]{64}$'),
  entries jsonb not null check (jsonb_typeof(entries)='array'),
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  actor_email text not null,
  unique (month, insurance_type, version)
);
create unique index if not exists hr_one_current_notice on public.hr_insurance_documents(month,insurance_type) where is_current;
create table if not exists public.hr_audit (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid not null references auth.users(id),
  actor_email text not null,
  action text not null,
  target text not null,
  before_value jsonb,
  after_value jsonb
);
alter table public.hr_insurance_documents enable row level security;
alter table public.hr_audit enable row level security;
revoke all on public.hr_insurance_documents,public.hr_audit from public,anon,authenticated;
grant select on public.hr_insurance_documents,public.hr_audit to authenticated;
create policy "HR operators read insurance" on public.hr_insurance_documents for select to authenticated
 using(public.binder_has_role(array['admin','editor']));
create policy "HR operators read audit" on public.hr_audit for select to authenticated
 using(public.binder_has_role(array['admin','editor']));

create or replace function public.binder_save_insurance(
 p_month text,p_type text,p_hash text,p_entries jsonb,p_expected_version integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare previous public.hr_insurance_documents; saved public.hr_insurance_documents;
 entry jsonb; field text; expected_keys text[]; source_keys text[]; emp jsonb;
 normalized jsonb:='[]'::jsonb; ids text[]:='{}'; rows_used text[]:='{}';
begin
 if auth.uid() is null or not public.binder_has_role(array['admin','editor']) then
   raise exception '보험자료 저장 권한이 없습니다.' using errcode='42501'; end if;
 if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
   or p_type is null or p_type not in ('health','pension','employment','accident')
   or p_expected_version is null or p_expected_version<0 then raise exception '문서 정보가 올바르지 않습니다.'; end if;
 if p_entries is null or jsonb_typeof(p_entries)<>'array' or jsonb_array_length(p_entries) not between 1 and 2000
   or octet_length(p_entries::text)>2000000 then raise exception '직원별 보험료 데이터가 올바르지 않습니다.'; end if;
 expected_keys:=case p_type
  when 'health' then array['type','healthBilledTotal','careBilledTotal']
  when 'pension' then array['type','employee','employer']
  when 'employment' then array['type','employeeUnemployment','employerUnemployment','employerSupport']
  else array['type','billedEmployerTotal','wageClaimIncluded'] end;
 for entry in select value from jsonb_array_elements(p_entries) loop
  if jsonb_typeof(entry)<>'object' or entry->>'employeeId' is null or entry->>'employeeId'=any(ids)
    or jsonb_typeof(entry->'source') is distinct from 'object' or entry->'source'->>'type' is distinct from p_type
    then raise exception '직원 연결이 없거나 중복입니다.'; end if;
  select value into emp from public.app_state s,jsonb_array_elements(s.payload->'employees') where s.id=1 and value->>'id'=entry->>'employeeId';
  if emp is null then raise exception '현재 직원 목록에 없는 직원입니다.'; end if;
  if entry->>'sourceRow' is null or entry->>'sourceRow' !~ '^row-[1-9][0-9]*$' or entry->>'sourceRow'=any(rows_used)
    then raise exception '원본 행 연결이 없거나 중복입니다.'; end if;
  select array_agg(key order by key) into source_keys from jsonb_object_keys(entry->'source') key;
  if source_keys is distinct from (select array_agg(x order by x) from unnest(expected_keys) x) then raise exception '허용되지 않은 보험료 항목입니다.'; end if;
  foreach field in array expected_keys loop
   if field<>'type' and (jsonb_typeof(entry->'source'->field) is distinct from 'number'
     or (entry->'source'->>field)::numeric<>trunc((entry->'source'->>field)::numeric)
     or abs((entry->'source'->>field)::numeric)>1000000000000) then raise exception '보험료는 원 단위 정수여야 합니다.'; end if;
  end loop;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('employeeId',emp->>'id','employeeName',emp->>'name','sourceRow',entry->>'sourceRow','source',entry->'source'));
  ids:=array_append(ids,entry->>'employeeId');
  rows_used:=array_append(rows_used,entry->>'sourceRow');
 end loop;
 -- Stable employee order gives exact idempotency, independent of JSON key order.
 select jsonb_agg(value order by value->>'employeeId') into normalized from jsonb_array_elements(normalized);
 perform pg_advisory_xact_lock(hashtextextended('binder-insurance:'||p_month||':'||p_type,0));
 select * into previous from public.hr_insurance_documents where month=p_month and insurance_type=p_type and is_current for update;
 if previous.id is not null and previous.source_hash=p_hash and previous.entries=normalized then return to_jsonb(previous); end if;
 if coalesce(previous.version,0)<>p_expected_version then raise exception '다른 사용자가 이 월의 자료를 변경했습니다. 최신 자료와 다시 비교해주세요.' using errcode='40001'; end if;
 update public.hr_insurance_documents set is_current=false where id=previous.id;
 insert into public.hr_insurance_documents(month,insurance_type,version,source_hash,entries,created_by,actor_email)
 values(p_month,p_type,p_expected_version+1,p_hash,normalized,auth.uid(),lower(auth.jwt()->>'email')) returning * into saved;
 insert into public.hr_audit(actor_id,actor_email,action,target,before_value,after_value)
 values(auth.uid(),lower(auth.jwt()->>'email'),'insurance.replace',p_month||'/'||p_type,
  case when previous.id is null then null else to_jsonb(previous) end,to_jsonb(saved));
 return to_jsonb(saved);
end; $$;
revoke all on function public.binder_save_insurance(text,text,text,jsonb,integer) from public,anon;
grant execute on function public.binder_save_insurance(text,text,text,jsonb,integer) to authenticated;
commit;
