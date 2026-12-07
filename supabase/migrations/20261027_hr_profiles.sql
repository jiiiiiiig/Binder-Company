-- Private effective-dated payroll inputs. Payroll data never enters public app_state.
begin;
create table if not exists public.hr_employee_profiles (
 employee_id text primary key, version integer not null check(version>0),
 profile jsonb not null, updated_at timestamptz not null default now(),
 updated_by uuid not null references auth.users(id)
);
alter table public.hr_employee_profiles enable row level security;
revoke all on public.hr_employee_profiles from public,anon,authenticated;
grant select on public.hr_employee_profiles to authenticated;
create policy "HR operators read profiles" on public.hr_employee_profiles for select to authenticated
 using(public.binder_has_role(array['admin','editor']));
create or replace function public.binder_save_hr_profile(p_employee_id text,p_profile jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.hr_employee_profiles; saved public.hr_employee_profiles; m text; s jsonb; f text; normalized jsonb; hire date; departure date;
begin
 if auth.uid() is null or not public.binder_has_role(array['admin','editor']) then raise exception '권한이 없습니다.' using errcode='42501'; end if;
 if p_expected_version is null or p_expected_version<0 or not exists(select 1 from public.app_state,jsonb_array_elements(payload->'employees') e where id=1 and e->>'id'=p_employee_id)
 then raise exception '직원 정보가 올바르지 않습니다.'; end if;
 if jsonb_typeof(p_profile) is distinct from 'object' or octet_length(p_profile::text)>100000 or jsonb_typeof(p_profile->'effective') is distinct from 'object'
 then raise exception '급여 설정을 확인해주세요.'; end if;
 if nullif(p_profile->>'hireDate','') is not null then
  hire:=(p_profile->>'hireDate')::date;
  if to_char(hire,'YYYY-MM-DD')<>p_profile->>'hireDate' then raise exception '입사일을 확인해주세요.'; end if;
 end if;
 if nullif(p_profile->>'lastWorkingDate','') is not null then
  departure:=(p_profile->>'lastWorkingDate')::date;
  if to_char(departure,'YYYY-MM-DD')<>p_profile->>'lastWorkingDate' or departure<hire then raise exception '마지막 근무일을 확인해주세요.'; end if;
 end if;
 for m,s in select key,value from jsonb_each(p_profile->'effective') loop
  if m!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or jsonb_typeof(s)<>'object' or (select count(*) from jsonb_object_keys(s))<>4 then raise exception '적용 월 또는 설정 항목을 확인해주세요.'; end if;
  foreach f in array array['mealExempt','childcareExempt','dependents','eligibleChildren'] loop
   if jsonb_typeof(s->f) is distinct from 'number' or (s->>f)::numeric<>trunc((s->>f)::numeric) or (s->>f)::numeric<0 or (s->>f)::numeric>1000000000 then raise exception '설정은 0 이상의 정수여야 합니다.'; end if;
  end loop;
  if (s->>'dependents')::integer not between 1 and 100 or (s->>'eligibleChildren')::integer >= (s->>'dependents')::integer then raise exception '본인 포함 가족 수와 자녀 수를 확인해주세요.'; end if;
 end loop;
 normalized:=jsonb_build_object('hireDate',hire,'lastWorkingDate',departure,'effective',p_profile->'effective');
 perform pg_advisory_xact_lock(hashtextextended('binder-hr-profile:'||p_employee_id,0));
 select * into old from public.hr_employee_profiles where employee_id=p_employee_id for update;
 if old.profile=normalized then return to_jsonb(old); end if;
 if coalesce(old.version,0)<>p_expected_version then raise exception '다른 사용자가 먼저 저장했습니다. 최신 설정을 확인해주세요.' using errcode='40001'; end if;
 insert into public.hr_employee_profiles(employee_id,version,profile,updated_by) values(p_employee_id,p_expected_version+1,normalized,auth.uid())
 on conflict(employee_id) do update set version=excluded.version,profile=excluded.profile,updated_at=now(),updated_by=auth.uid() returning * into saved;
 insert into public.hr_audit(actor_id,actor_email,action,target,before_value,after_value) values(auth.uid(),lower(auth.jwt()->>'email'),'payroll.profile',p_employee_id,to_jsonb(old),to_jsonb(saved));
 return to_jsonb(saved);
end; $$;
revoke all on function public.binder_save_hr_profile(text,jsonb,integer) from public,anon;
grant execute on function public.binder_save_hr_profile(text,jsonb,integer) to authenticated;
commit;
