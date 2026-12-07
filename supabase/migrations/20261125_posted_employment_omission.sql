-- Forward-only, no stored data or access-policy changes. Preserve all private
-- exemption code and function attributes; replace only the missing-row predicate.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $migration$
declare prior record; after_change record; definition text;
 old_fragment text := $old$if notice.month=k and emp->>'joined'=k then continue; end if;$old$;
 new_fragment text := $new$if notice.month=k and (t in ('employment','accident') or emp->>'joined'=k)
        and not exists(select 1 from jsonb_array_elements(coalesce(notice.entries,'[]')) unresolved
         where unresolved->>'employeeId' is distinct from emp->>'id'
          and lower(regexp_replace(unresolved->>'employeeName','[[:space:]]','','g'))=lower(regexp_replace(emp->>'name','[[:space:]]','','g')))
       then continue; end if;$new$;
begin
 select oid,proowner,proacl,proconfig,prosecdef,provolatile,pg_get_functiondef(oid) as body into prior
 from pg_proc where oid=to_regprocedure('public.binder_hr_labor_amounts(timestamptz)');
 if prior.oid is null or not prior.prosecdef or prior.provolatile<>'s' then raise exception 'Unrecognized labor function requires review';end if;
 definition:=prior.body;
 if position(new_fragment in definition)>0 and position(old_fragment in definition)=0 then return;end if;
 if (length(definition)-length(replace(definition,old_fragment,'')))/length(old_fragment)<>1 then raise exception 'Unrecognized omission predicate requires review';end if;
 execute replace(definition,old_fragment,new_fragment);
 select proowner,proacl,proconfig,prosecdef,provolatile into after_change from pg_proc where oid=prior.oid;
 if after_change.proowner is distinct from prior.proowner or after_change.proacl is distinct from prior.proacl
 or after_change.proconfig is distinct from prior.proconfig or after_change.prosecdef is distinct from prior.prosecdef
 or after_change.provolatile is distinct from prior.provolatile then raise exception 'Labor function access attributes changed';end if;
end $migration$;
commit;
