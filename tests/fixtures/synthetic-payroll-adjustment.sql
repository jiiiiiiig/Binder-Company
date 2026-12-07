-- Synthetic regression fixture. Never execute against a hosted database.
begin;
do $operation$
declare actor uuid; state jsonb; target text; employee jsonb; target_id text; matches integer;
 old public.hr_employee_profiles; saved public.hr_employee_profiles;
 original jsonb; effective jsonb; next_effective jsonb; next_profile jsonb;
 boundary text; baseline text; extra text[]; settings jsonb; field text;
begin
 select id into strict actor from auth.users where lower(email)='owner@example.invalid';
 if (select count(*) from public.authorized_users where lower(email)='owner@example.invalid')<>1
  or not exists(select 1 from public.authorized_users where lower(email)='owner@example.invalid' and active and role='admin') then
  raise exception '요청 관리자 계정을 확인할 수 없습니다.'; end if;
 select payload into strict state from public.app_state where id=1 for share;
 if jsonb_typeof(state->'employees') is distinct from 'array' then raise exception '직원 목록을 확인해주세요.'; end if;
 for target in select unnest(array['SYNTHETIC_PERSON_1','SYNTHETIC_PERSON_2','SYNTHETIC_PERSON_3']) loop
  select count(*),min(value::text)::jsonb into matches,employee from jsonb_array_elements(state->'employees')
   where regexp_replace(value->>'name','[[:space:]]','','g')=target;
  if matches<>1 or nullif(btrim(employee->>'id'),'') is null then
   raise exception '%: 직원이 없거나 동명이인이 있어 일괄 적용을 중단합니다.',target; end if;
  target_id:=employee->>'id';
  if (select count(*) from jsonb_array_elements(state->'employees') where value->>'id'=target_id)<>1 then
   raise exception '%: 중복 직원 ID가 있어 일괄 적용을 중단합니다.',target; end if;
  perform pg_advisory_xact_lock(hashtextextended('binder-hr-profile:'||target_id,0));
  select * into old from public.hr_employee_profiles p where p.employee_id=target_id for update;
  original:=coalesce(old.profile,jsonb_build_object('hireDate',null,'lastWorkingDate',null,'effective','{}'::jsonb));
  effective:=original->'effective';
  if jsonb_typeof(original) is distinct from 'object' or jsonb_typeof(effective) is distinct from 'object'
   or octet_length(original::text)>100000 then raise exception '%: 기존 급여 설정을 확인해주세요.',target; end if;
  for boundary,settings in select key,value from jsonb_each(effective) loop
   if boundary!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or jsonb_typeof(settings) is distinct from 'object'
    or (select count(*) from jsonb_object_keys(settings))<>4 then raise exception '%: 적용 월 또는 설정 항목을 확인해주세요.',target; end if;
   foreach field in array array['mealExempt','childcareExempt','dependents','eligibleChildren'] loop
    if jsonb_typeof(settings->field) is distinct from 'number' or (settings->>field)::numeric<>trunc((settings->>field)::numeric)
     or (settings->>field)::numeric<0 or (settings->>field)::numeric>1000000000 then raise exception '%: 기존 설정 금액을 확인해주세요.',target; end if;
   end loop;
   if (settings->>'dependents')::integer not between 1 and 100 or (settings->>'eligibleChildren')::integer >= (settings->>'dependents')::integer then
    raise exception '%: 가족 정보를 확인해주세요.',target; end if;
  end loop;
  if target='SYNTHETIC_PERSON_3' then
   if nullif(employee->>'joined','') is not null and employee->>'joined'!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' then
    raise exception '%: 입사 월을 확인해주세요.',target; end if;
   baseline:=least(coalesce(nullif(employee->>'joined',''),'2024-01'),'2024-01',coalesce((select min(key) from jsonb_each(effective)),'2024-01'));
   extra:=array[baseline];
  elsif target='SYNTHETIC_PERSON_2' then extra:=array['2024-01','2026-07'];
  else extra:=array['2024-01']; end if;
  next_effective:=effective;
  for boundary in select key from jsonb_each(effective) union select unnest(extra) order by 1 loop
   select value into settings from jsonb_each(effective) where key<=boundary order by key desc limit 1;
   settings:=coalesce(settings,jsonb_build_object('mealExempt',200000,'childcareExempt',0,'dependents',1,'eligibleChildren',0));
   if target='SYNTHETIC_PERSON_1' and boundary>='2024-01' then settings:=jsonb_set(settings,'{childcareExempt}','200000'::jsonb);
   elsif target='SYNTHETIC_PERSON_2' then settings:=jsonb_set(settings,'{childcareExempt}',case when boundary>='2026-07' then '200000'::jsonb else '0'::jsonb end);
   elsif target='SYNTHETIC_PERSON_3' then settings:=jsonb_set(jsonb_set(settings,'{mealExempt}','0'::jsonb),'{childcareExempt}','0'::jsonb); end if;
   next_effective:=jsonb_set(next_effective,array[boundary],settings,true);
  end loop;
  next_profile:=jsonb_set(original,'{effective}',next_effective,true);
  if old.profile is not distinct from next_profile then continue; end if;
  insert into public.hr_employee_profiles(employee_id,version,profile,updated_by)
   values(target_id,coalesce(old.version,0)+1,next_profile,actor)
   on conflict(employee_id) do update set version=excluded.version,profile=excluded.profile,updated_at=now(),updated_by=excluded.updated_by returning * into saved;
  insert into public.hr_audit(actor_id,actor_email,action,target,before_value,after_value)
   values(actor,'owner@example.invalid','payroll.profile',target_id,
    case when old.employee_id is null then null else to_jsonb(old) end,to_jsonb(saved));
 end loop;
end;
$operation$;
commit;
