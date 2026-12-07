-- Schema change only. No owner, application row, or storage object is seeded.
-- Apply independently from application deployment, after approval and schema review.
begin;
create table public.binder_environment_owner (
  singleton boolean primary key default true check(singleton),
  user_id uuid not null unique references auth.users(id)
);
alter table public.binder_environment_owner enable row level security;
revoke all on public.binder_environment_owner from public,anon,authenticated;

create or replace function public.binder_verified_email()
returns text language sql stable security definer set search_path='' as $$
 select lower(u.email) from auth.users u
 where u.id=auth.uid() and u.email_confirmed_at is not null
 and lower(u.email)=lower(auth.jwt()->>'email')
$$;
create or replace function public.binder_is_access_owner()
returns boolean language sql stable security definer set search_path='' as $$
 select public.binder_verified_email() is not null and exists(
  select 1 from public.binder_environment_owner o where o.user_id=auth.uid()
 )
$$;
create or replace function public.binder_owner_email()
returns text language sql stable security definer set search_path='' as $$
 select case when public.binder_is_access_owner() then public.binder_verified_email() end
$$;
create or replace function public.binder_has_role(allowed_roles text[])
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.authorized_users u
  where lower(u.email)=public.binder_verified_email() and u.active and u.role=any(allowed_roles))
$$;
create or replace function public.binder_finance_email()
returns text language sql stable security definer set search_path='' as $$
 select public.binder_verified_email()
$$;
create or replace function public.binder_finance_role()
returns text language sql stable security definer set search_path='' as $$
 select case when public.binder_is_access_owner() then 'owner'
 else (select m.role from public.finance_members m where m.email=public.binder_verified_email() and m.active) end
$$;

-- Restrictive policies intersect any existing permissive policy.
create policy binder_verified_user_read_guard on public.authorized_users as restrictive
 for select to authenticated using(lower(email)=public.binder_verified_email() or public.binder_is_access_owner());
create policy binder_owner_insert_guard on public.authorized_users as restrictive
 for insert to authenticated with check(public.binder_is_access_owner() and
  (lower(email)<>public.binder_owner_email() or (role='admin' and active)));
create policy binder_owner_update_guard on public.authorized_users as restrictive
 for update to authenticated using(public.binder_is_access_owner()) with check(public.binder_is_access_owner() and
  (lower(email)<>public.binder_owner_email() or (role='admin' and active)));
create policy binder_owner_delete_guard on public.authorized_users as restrictive
 for delete to authenticated using(public.binder_is_access_owner() and lower(email)<>public.binder_owner_email());
create policy binder_verified_state_read_guard on public.app_state as restrictive
 for select to authenticated using(public.binder_has_role(array['admin','editor','viewer']));
create policy binder_verified_state_insert_guard on public.app_state as restrictive
 for insert to authenticated with check(public.binder_has_role(array['admin','editor']));
create policy binder_verified_state_update_guard on public.app_state as restrictive
 for update to authenticated using(public.binder_has_role(array['admin','editor'])) with check(public.binder_has_role(array['admin','editor']));
revoke delete on public.app_state from authenticated;

-- Replace historical owner policies without an organization-specific address.
create policy binder_environment_owner_manage on public.authorized_users
 for all to authenticated using(public.binder_is_access_owner()) with check(public.binder_is_access_owner() and
  (lower(email)<>public.binder_owner_email() or (role='admin' and active)));

revoke all on function public.binder_verified_email(),public.binder_is_access_owner(),public.binder_owner_email(),public.binder_has_role(text[]),public.binder_finance_email(),public.binder_finance_role() from public,anon,authenticated;
grant execute on function public.binder_verified_email(),public.binder_is_access_owner(),public.binder_owner_email(),public.binder_has_role(text[]),public.binder_finance_email(),public.binder_finance_role() to authenticated;
create or replace function public.binder_finance_member(p_email text,p_role text,p_active boolean,p_expected_version integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.finance_members; saved public.finance_members; v_email text:=lower(trim(p_email));
begin
 if public.binder_finance_role() is distinct from 'owner' then raise exception '관리자만 권한을 설정할 수 있습니다.' using errcode='42501'; end if;
 if v_email is null or v_email=public.binder_owner_email() or v_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(v_email)>254 or coalesce(p_role,'') not in ('editor','viewer') or p_active is null or p_expected_version is null or p_expected_version<0 then raise exception '권한 설정을 확인해주세요.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('binder-finance-member:'||v_email,0)); select * into old from public.finance_members m where m.email=v_email for update;
 if coalesce(old.version,0)<>p_expected_version then raise exception '권한이 먼저 변경되었습니다.' using errcode='40001'; end if;
 insert into public.finance_members(email,role,active,version,updated_by) values(v_email,p_role,p_active,p_expected_version+1,auth.uid())
 on conflict(email) do update set role=excluded.role,active=excluded.active,version=excluded.version,updated_at=now(),updated_by=auth.uid() returning * into saved;
 insert into public.finance_audit(actor_id,actor_email,action,target,before_value,after_value) values(auth.uid(),public.binder_finance_email(),'member.save',v_email,to_jsonb(old),to_jsonb(saved));return to_jsonb(saved);
end; $$;
-- Per-person assignments are environment data. No existing assignment is changed here.
create or replace function public.binder_hr_labor_amounts(p_expected_updated_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare state jsonb; state_time timestamptz; project jsonb; emp jsonb; allocation jsonb; phase jsonb;
 k text; mode text; rate numeric; salary numeric; employer numeric; source jsonb; notice public.hr_insurance_documents;
 t text; profile jsonb; settings jsonb; basis numeric; estimated numeric; hire date; departure date; anniversary date; today date:=(now() at time zone 'Asia/Seoul')::date;
 planned_ret numeric; allowed_ret numeric; amount numeric; executable numeric; forecast boolean;
 issues jsonb; output jsonb:='{}'; by_employee jsonb; by_month jsonb;
 hire_month text; anniversary_month text; departure_month text;
begin
 if auth.uid() is null or not public.binder_has_role(array['admin','editor','viewer']) then raise exception '권한이 없습니다.' using errcode='42501'; end if;
 select payload,updated_at into state,state_time from public.app_state where id=1;
 if state_time is distinct from p_expected_updated_at then raise exception '최신 과제 데이터로 다시 계산해야 합니다.' using errcode='40001'; end if;
 for project in select value from jsonb_array_elements(state->'projects') where value->>'laborMethod'='actual-insurance' loop
  by_employee:='{}';
  for emp in select value from jsonb_array_elements(state->'employees') loop
   select value into allocation from jsonb_array_elements(project->'allocations') where value->>'employeeId'=emp->>'id' limit 1;
   if allocation is null then continue; end if;
   select h.profile into profile from public.hr_employee_profiles h where employee_id=emp->>'id';
   hire:=nullif(profile->>'hireDate','')::date; departure:=nullif(profile->>'lastWorkingDate','')::date;
   anniversary:=case when to_char(hire,'MM-DD')='02-29' then make_date(extract(year from hire)::integer+1,3,1) else (hire+interval '1 year')::date end;
   hire_month:=coalesce(to_char(hire,'YYYY-MM'),nullif(emp->>'joined',''));
   anniversary_month:=coalesce(to_char(anniversary,'YYYY-MM'),to_char((hire_month||'-01')::date+interval '1 year','YYYY-MM'));
   departure_month:=coalesce(to_char(departure,'YYYY-MM'),case when nullif(emp->>'left','') is not null then to_char((emp->>'left'||'-01')::date-interval '1 month','YYYY-MM') end);
   by_month:='{}';
   for k in select to_char(m,'YYYY-MM') from generate_series((project->>'start'||'-01')::date,(project->>'end'||'-01')::date,interval '1 month') m loop
    select value into phase from jsonb_array_elements(project->'phases') where value->>'start'<=k and value->>'end'>=k limit 1;
    mode:=coalesce(allocation->'phaseKinds'->>(phase->>'id'),allocation->>'kind','미참여');
    if mode='MIX' then mode:=case when allocation->'monthKinds'->>k='현물' then '현물' else '현금' end; end if;
    rate:=case when coalesce((allocation->>'youthNew')::boolean,false) then 100 else coalesce((allocation->'rates'->>k)::numeric,0) end;
    if phase is null or mode='미참여' or coalesce((allocation->'excluded'->>k)::boolean,false) or k<emp->>'joined' or (nullif(emp->>'left','') is not null and k>=emp->>'left') then rate:=0; end if;
    amount:=0; executable:=0; forecast:=false; issues:='[]';
    if rate<>0 then
     salary:=(emp->'salaries'->>k)::numeric*1000; employer:=0; planned_ret:=0; allowed_ret:=0;
     select value into settings from jsonb_each(coalesce(profile->'effective','{}')) where key<=k order by key desc limit 1;
     basis:=salary-coalesce((settings->>'mealExempt')::numeric,200000)-coalesce((settings->>'childcareExempt')::numeric,0);
     if salary is null then issues:=issues||'"기본급 미입력"'::jsonb; end if;
     if rate<0 or rate>100 then issues:=issues||'"참여율 범위 확인 필요"'::jsonb; end if;
     foreach t in array array['health','pension','employment','accident'] loop
      if coalesce(emp->'insuranceExemptions','[]'::jsonb) ? t then continue; end if;
      select * into notice from public.hr_insurance_documents where is_current and insurance_type=t and month<=k order by month desc limit 1;
      select value->'source' into source from jsonb_array_elements(coalesce(notice.entries,'[]')) where value->>'employeeId'=emp->>'id';
      if source is null then
       if notice.month=k and emp->>'joined'=k then continue; end if;
       issues:=issues||to_jsonb(t||': 고지내역 또는 예측 기준 필요');
      elsif notice.month=k then
       -- Exact-month bills always win, including zero, refunds and catch-up bills.
       employer:=employer+case t when 'health' then (source->>'healthBilledTotal')::numeric+(source->>'careBilledTotal')::numeric
        when 'pension' then (source->>'employer')::numeric
        when 'employment' then (source->>'employerUnemployment')::numeric+(source->>'employerSupport')::numeric
        else (source->>'billedEmployerTotal')::numeric end;
      else
       estimated:=public.binder_hr_normal_insurance(k,t,basis,source);
       forecast:=true;
       if estimated is null then issues:=issues||to_jsonb(t||': 정상 월 예측 기준 필요');
       else employer:=employer+estimated; end if;
      end if;
     end loop;
     if hire_month is null then issues:=issues||'"입사 정보 필요"'::jsonb;
     elsif anniversary_month<=phase->>'end'
      and (departure is null or anniversary is null or departure>=anniversary)
      and (departure_month is null or departure_month>=anniversary_month)
      and k>=hire_month and (departure_month is null or k<=departure_month) then
      planned_ret:=salary;
      if ((hire is not null and today>=anniversary) or (hire is null and to_char(today,'YYYY-MM')>anniversary_month and departure_month is distinct from anniversary_month))
       and k<=to_char(today,'YYYY-MM') then allowed_ret:=salary; end if;
     end if;
     forecast:=forecast or k>to_char(today,'YYYY-MM');
     if jsonb_array_length(issues)>0 then amount:=null; executable:=null;
     else
      amount:=floor(((salary+employer)*12+planned_ret)*rate/1200);
      executable:=case when forecast then null else floor(((salary+employer)*12+allowed_ret)*rate/1200) end;
      forecast:=forecast or planned_ret<>allowed_ret;
     end if;
    end if;
    by_month:=by_month||jsonb_build_object(k,jsonb_build_object('amount',amount,'executableAmount',executable,'forecast',forecast,'issues',issues,'kind',case when rate=0 then '미참여' else mode end,'rate',rate));
   end loop;
   by_employee:=by_employee||jsonb_build_object(emp->>'id',by_month);
  end loop;
  output:=output||jsonb_build_object(project->>'id',by_employee);
 end loop;
 return output;
end; $$;
commit;
