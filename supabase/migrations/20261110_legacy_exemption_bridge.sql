-- Preserve a known pre-isolation eligibility predicate inside its own database.
-- No business row is read or rewritten by this migration. RPC bodies execute only for normal authorized app requests.
-- During the first existing-production transition, run once BEFORE identity replacement to capture the old predicate,
-- then again AFTER identity replacement to attach it to the common calculator. Fresh databases use a false fallback.
begin;
do $bridge$
declare source_text text; condition_text text; expression_text text; definition text;
 standard_clause constant text:=$clause$if coalesce(emp->'insuranceExemptions','[]'::jsonb) ? t then continue; end if;$clause$;
 bridge_clause constant text:=$clause$if (case when jsonb_typeof(emp->'insuranceExemptions')='array' then (emp->'insuranceExemptions') ? t else public.binder_legacy_insurance_exempt_v1(emp->>'id',emp->>'name',t) end) then continue; end if;$clause$;
 legacy_pattern constant text:=$rx$if[[:space:]]+(emp->>'id'[[:space:]]*=[[:space:]]*'(?:[^']|'')+'[[:space:]]+and[[:space:]]+regexp_replace\(emp->>'name',[[:space:]]*'(?:[^']|'')*',[[:space:]]*'',[[:space:]]*'g'\)[[:space:]]*=[[:space:]]*'(?:[^']|'')+'[[:space:]]+and[[:space:]]+t[[:space:]]+in[[:space:]]*\('employment',[[:space:]]*'accident'\))[[:space:]]+then[[:space:]]+continue;[[:space:]]+end[[:space:]]+if;$rx$;
begin
 select prosrc into source_text from pg_proc where oid=to_regprocedure('public.binder_hr_labor_amounts(timestamp with time zone)');
 if source_text is null then raise exception 'Existing calculator required';end if;
 if to_regprocedure('public.binder_legacy_insurance_exempt_v1(text,text,text)') is null then
  condition_text:=(regexp_match(source_text,legacy_pattern,'i'))[1];
  if condition_text is null then
   if position(standard_clause in source_text)=0 then raise exception 'Unrecognized legacy calculator; preserve and review before changing it';end if;
   expression_text:='select false';
  else
   expression_text:=replace(replace(condition_text,$q$emp->>'id'$q$,'p_employee_id'),$q$emp->>'name'$q$,'p_employee_name');
   expression_text:=regexp_replace(expression_text,'\mt\M[[:space:]]+in','p_type in','i');
   expression_text:='select coalesce(('||expression_text||'),false)';
  end if;
  execute format('create function public.binder_legacy_insurance_exempt_v1(p_employee_id text,p_employee_name text,p_type text) returns boolean language sql immutable security invoker set search_path='''' as %L',expression_text);
 end if;
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.binder_legacy_insurance_exempt_v1(text,text,text)') and not prosecdef and provolatile='i' and prorettype='boolean'::regtype and proconfig=array['search_path=""']) then
  raise exception 'Legacy predicate attributes differ';
 end if;
 if position(standard_clause in source_text)>0 then
  if (length(source_text)-length(replace(source_text,standard_clause,'')))/length(standard_clause)<>1 then raise exception 'Ambiguous calculator clause';end if;
  definition:=replace(pg_get_functiondef(to_regprocedure('public.binder_hr_labor_amounts(timestamp with time zone)')),standard_clause,bridge_clause);
  execute definition;
 elsif position('binder_legacy_insurance_exempt_v1' in source_text)=0 and (regexp_match(source_text,legacy_pattern,'i'))[1] is null then
  raise exception 'Calculator eligibility was not recognized';
 end if;
end $bridge$;
revoke all on function public.binder_legacy_insurance_exempt_v1(text,text,text) from public,anon,authenticated;

create or replace function public.binder_hr_legacy_exemptions_v1(p_expected_updated_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $rpc$
declare state jsonb; state_time timestamptz; employee jsonb; types jsonb; output jsonb:='{}';
begin
 if auth.uid() is null or not public.binder_has_role(array['admin','editor']) then raise exception 'Permission required' using errcode='42501';end if;
 select payload,updated_at into state,state_time from public.app_state where id=1;
 if state_time is distinct from p_expected_updated_at then raise exception 'Latest state required' using errcode='PT409';end if;
 for employee in select value from jsonb_array_elements(coalesce(state->'employees','[]')) loop
  if jsonb_typeof(employee->'insuranceExemptions')='array' then continue;end if;
  select coalesce(jsonb_agg(t order by t),'[]') into types from unnest(array['health','pension','employment','accident']) t
   where public.binder_legacy_insurance_exempt_v1(employee->>'id',employee->>'name',t);
  if jsonb_array_length(types)>0 then
   output:=output||jsonb_build_object(employee->>'id',jsonb_build_object('name',employee->>'name','types',types));
  end if;
 end loop;
 return output;
end $rpc$;
revoke all on function public.binder_hr_legacy_exemptions_v1(timestamptz) from public,anon,authenticated;
grant execute on function public.binder_hr_legacy_exemptions_v1(timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
