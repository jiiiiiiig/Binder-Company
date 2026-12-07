-- Forward-only calculation repair; no stored rows, identities, policies or grants change.
-- Missing posted employment/accident charges are planned in the first following
-- month, then normal monthly amounts. Actual notices always retain precedence.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $migration$
declare prior record; after_change record; definition text;
 old_fragment text := $old$issues:=issues||to_jsonb(t||': 고지내역 또는 예측 기준 필요');$old$;
 new_fragment text := $new$-- binder_deferred_insurance_forecast_v1
       if t in ('employment','accident') and (notice.month is null or notice.month<k)
        and nullif(emp->>'joined','') is not null and emp->>'joined'<=k
        and not exists(select 1 from jsonb_array_elements(coalesce(notice.entries,'[]')) unresolved
         where unresolved->>'employeeId' is distinct from emp->>'id'
          and lower(regexp_replace(unresolved->>'employeeName','[[:space:]]','','g'))=lower(regexp_replace(emp->>'name','[[:space:]]','','g')))
       then
        declare fm text; pending text; months text[]:=array[k]; previous public.hr_insurance_documents;
         monthly_salary numeric; monthly_basis numeric; monthly_settings jsonb; monthly_amount numeric; deferred numeric:=0; valid boolean:=true;
        begin
         if notice.month is not null and to_char((notice.month||'-01')::date+interval '1 month','YYYY-MM')=k then
          pending:=notice.month;
          while pending>=emp->>'joined' loop
           select * into previous from public.hr_insurance_documents where is_current and insurance_type=t and month=pending;
           exit when previous.month is null or exists(select 1 from jsonb_array_elements(coalesce(previous.entries,'[]')) entry
            where entry->>'employeeId'=emp->>'id' or lower(regexp_replace(entry->>'employeeName','[[:space:]]','','g'))=lower(regexp_replace(emp->>'name','[[:space:]]','','g')));
           months:=array_prepend(pending,months);
           pending:=to_char((pending||'-01')::date-interval '1 month','YYYY-MM');
          end loop;
         end if;
         foreach fm in array months loop
          monthly_salary:=(emp->'salaries'->>fm)::numeric*1000;
          select value into monthly_settings from jsonb_each(coalesce(profile->'effective','{}')) where key<=fm order by key desc limit 1;
          monthly_basis:=monthly_salary-coalesce((monthly_settings->>'mealExempt')::numeric,200000)-coalesce((monthly_settings->>'childcareExempt')::numeric,0);
          monthly_amount:=public.binder_hr_normal_insurance(fm,t,monthly_basis,
           case t when 'employment' then '{"employerUnemployment":1,"employerSupport":1}'::jsonb else '{"billedEmployerTotal":1}'::jsonb end);
          if monthly_amount is null then valid:=false;exit;end if;
          deferred:=deferred+monthly_amount;
         end loop;
         forecast:=true;
         if valid then employer:=employer+deferred;
         else issues:=issues||to_jsonb(t||': 정상 월 예측 기준 필요');end if;
        end;
       else
        issues:=issues||to_jsonb(t||': 고지내역 또는 예측 기준 필요');
       end if;$new$;
 old_output text := $old$'amount',amount,'executableAmount',executable,$old$;
 new_output text := $new$'amount',amount,'executableAmount',executable,'payrollAmount',case
     when amount is not null then null
     when salary is not null and rate>0 and rate<=100 and not exists(select 1 from jsonb_array_elements_text(issues) issue
       where issue !~ '^(health|pension|employment|accident): ')
     then floor(((salary+employer)*12+planned_ret)*rate/1200) else null end,$new$;
begin
 select oid,proowner,proacl,proconfig,prosecdef,provolatile,pg_get_functiondef(oid) as body into prior
 from pg_proc where oid=to_regprocedure('public.binder_hr_labor_amounts(timestamptz)');
 if prior.oid is null or not prior.prosecdef or prior.provolatile<>'s' then raise exception 'Unrecognized labor function requires review';end if;
 definition:=prior.body;
 if position(new_fragment in definition)>0 and position(new_output in definition)>0 then return;end if;
 if (length(definition)-length(replace(definition,old_fragment,'')))/length(old_fragment)<>1
 or (length(definition)-length(replace(definition,old_output,'')))/length(old_output)<>1
 then raise exception 'Unrecognized calculation fragments require review';end if;
 execute replace(replace(definition,old_fragment,new_fragment),old_output,new_output);
 select proowner,proacl,proconfig,prosecdef,provolatile into after_change from pg_proc where oid=prior.oid;
 if after_change.proowner is distinct from prior.proowner or after_change.proacl is distinct from prior.proacl
 or after_change.proconfig is distinct from prior.proconfig or after_change.prosecdef is distinct from prior.prosecdef
 or after_change.provolatile is distinct from prior.provolatile then raise exception 'Labor function access attributes changed';end if;
end $migration$;
commit;
