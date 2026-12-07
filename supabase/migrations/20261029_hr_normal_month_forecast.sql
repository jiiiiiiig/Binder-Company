-- Forecast calculations only. Actual notices, salaries, private profiles and audit rows are untouched.
-- Company 2026 rates were supplied in the 사업장요율 조회: 7.50 permille accident incl. wage claim.
-- Future unannounced limits/rates use the last confirmed basis as an estimate, never as an actual bill.
begin;
create or replace function public.binder_hr_normal_insurance(p_month text,p_type text,p_basis numeric,p_source jsonb)
returns numeric language plpgsql immutable set search_path='' as $$
declare yr integer; health_rate numeric; care_rate numeric; health numeric; care numeric;
 lower_limit numeric; upper_limit numeric; pension_base numeric; pension_rate numeric;
 total numeric;
begin
 if p_month is null or p_month!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'
  or p_basis is null or p_basis<0 or p_basis<>trunc(p_basis) then return null; end if;
 yr:=substring(p_month,1,4)::integer;
 if yr<2024 then return null; end if;
 if p_type='health' then
  health_rate:=case when yr<2026 then 709 else 719 end;
  care_rate:=case when yr<2026 then 9182 else 9448 end;
  lower_limit:=case when yr<2026 then 9890 else 10080 end;
  upper_limit:=case yr when 2024 then 4240710 when 2025 then 4504170 else 4591740 end;
  health:=greatest(lower_limit,least(upper_limit,floor(p_basis*health_rate/200000)*10));
  care:=floor(health*care_rate/(health_rate*100)/10)*10;
  return (case when (p_source->>'healthBilledTotal')::numeric=0 then 0 else health end)
   +(case when (p_source->>'careBilledTotal')::numeric=0 then 0 else care end);
 elsif p_type='pension' then
  lower_limit:=case when p_month<'2024-07' then 370000 when p_month<'2025-07' then 390000 when p_month<'2026-07' then 400000 else 410000 end;
  upper_limit:=case when p_month<'2024-07' then 5900000 when p_month<'2025-07' then 6170000 when p_month<'2026-07' then 6370000 else 6590000 end;
  pension_base:=greatest(lower_limit,least(upper_limit,floor(p_basis/1000)*1000));
  pension_rate:=case when yr<2026 then 450 else 475+25*(least(yr,2033)-2026) end;
  return case when (p_source->>'employer')::numeric=0 then 0 else floor(pension_base*pension_rate/100000)*10 end;
 elsif p_type='employment' then
  return (case when (p_source->>'employerUnemployment')::numeric=0 then 0 else floor(p_basis*9/10000)*10 end)
   +(case when (p_source->>'employerSupport')::numeric=0 then 0 else floor(p_basis*25/100000)*10 end);
 elsif p_type='accident' then
  -- A real net-zero bill may include a nonzero wage-claim breakdown/offset.
  -- Preserve that source in actuals, but its forecast must remain total zero.
  if (p_source->>'billedEmployerTotal')::numeric=0 then return 0; end if;
  -- No earlier company-rate evidence was supplied. Do not invent a historical rate.
  if yr<2026 then return null; end if;
  total:=floor(p_basis*75/100000)*10;
  return total;
 end if;
 return null;
end; $$;
revoke all on function public.binder_hr_normal_insurance(text,text,numeric,jsonb) from public,anon,authenticated;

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
      if emp->>'id'='2' and regexp_replace(emp->>'name','\s','','g')='SYNTHETIC_PERSON_1' and t in ('employment','accident') then continue; end if;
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
-- CREATE OR REPLACE retains the existing private calculation RPC grants.
commit;
