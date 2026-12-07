-- Reviewed separately from code deployment. No application rows or grants change.
-- A business revision conflict is HTTP 409, not a retryable engine failure.
-- Preserve the live function bodies, including environment-specific behavior.
begin;
do $$
declare signature text; function_id oid; source_text text; replacement text;
 definition text; occurrences integer; completed integer:=0; attributes jsonb;
 pattern constant text:=$rx$errcode[[:space:]]*=[[:space:]]*'40001'$rx$;
 new_pattern constant text:=$rx$errcode[[:space:]]*=[[:space:]]*'PT409'$rx$;
begin
 foreach signature in array array[
  'public.binder_save_insurance(text,text,text,jsonb,integer)',
  'public.binder_save_hr_profile(text,jsonb,integer)',
  'public.binder_hr_labor_amounts(timestamp with time zone)',
  'public.binder_remember_insurance_names(jsonb)',
  'public.binder_finance_save(jsonb,integer)',
  'public.binder_finance_member(text,text,boolean,integer)',
  'public.binder_finance_attachment_status(uuid,text,integer)'
 ] loop
  function_id:=to_regprocedure(signature);
  if function_id is null then raise exception 'Reviewed conflict function is missing';end if;
  select prosrc,jsonb_build_array(proowner,prosecdef,proacl,proconfig,provolatile,
   proparallel,proleakproof,prorettype,proargtypes::text,proargdefaults::text,proisstrict,prolang)
   into source_text,attributes from pg_proc where oid=function_id and prokind='f'
   and prolang=(select oid from pg_language where lanname='plpgsql');
  if source_text is null then raise exception 'Reviewed function language differs';end if;
  select count(*) into occurrences from regexp_matches(source_text,pattern,'gi');
  if occurrences=1 then
   if source_text~*new_pattern then raise exception 'Mixed conflict handlers require review';end if;
   replacement:=regexp_replace(source_text,pattern,'errcode=''PT409''','gi');
   definition:=regexp_replace(pg_get_functiondef(function_id),pattern,'errcode=''PT409''','gi');
   execute definition;
   if (select prosrc from pg_proc where oid=function_id) is distinct from replacement then
    raise exception 'Unexpected function body change';end if;
  elsif occurrences=0 then
   select count(*) into occurrences from regexp_matches(source_text,new_pattern,'gi');
   if occurrences<>1 then raise exception 'Unrecognized conflict handler requires review';end if;
  else raise exception 'Unrecognized conflict handler count requires review';end if;
  if attributes is distinct from (select jsonb_build_array(proowner,prosecdef,proacl,
   proconfig,provolatile,proparallel,proleakproof,prorettype,proargtypes::text,
   proargdefaults::text,proisstrict,prolang) from pg_proc where oid=function_id)
  then raise exception 'Function permissions or attributes changed';end if;
  completed:=completed+1;
 end loop;
 if completed<>7 then raise exception 'Incomplete conflict handler review';end if;
end $$;
notify pgrst,'reload schema';
commit;
