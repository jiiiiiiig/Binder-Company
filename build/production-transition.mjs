import { createHash } from 'node:crypto';
const files=['20261102_environment_identity.sql','20261103_rpc_conflict_status.sql','20261109_connection_health.sql','20261110_legacy_exemption_bridge.sql','20261110_schema_revisions.sql'];
const body=source=>source.replaceAll('\r\n','\n').split('\n').filter(line=>!/^\s*(?:begin|commit);\s*$/i.test(line)).join('\n');
const fingerprint=value=>createHash('sha256').update(value.replaceAll('\r\n','\n')).digest('hex');
/** Emits generic SQL only. Existing private identity/eligibility literals never leave the database. */
export function productionTransitionSql(sources,expected){
 if(Object.keys(sources).sort().join('|')!==[...files].sort().join('|')||!['owner','calculator'].every(k=>/^[a-f0-9]{32}$/.test(expected[k]||'')))throw new Error('Reviewed transition inputs required');
 const execute=(name,index)=>{const tag='$binder_transition_'+index+'$';const sql=body(sources[name]);if(sql.includes(tag))throw new Error('Transition delimiter rejected');return 'execute '+tag+sql+tag+';';};
 const statements=[execute(files[3],1),execute(files[0],2),execute(files[3],3),execute(files[1],4),execute(files[2],5),execute(files[4],6)];
 const legacyPattern=sources[files[3]].match(/legacy_pattern constant text:=\$rx\$([\s\S]*?)\$rx\$/)?.[1];
 if(!legacyPattern||legacyPattern.includes('$eligibility$'))throw new Error('Reviewed legacy predicate pattern required');
 const journal=files.map(name=>`insert into public.binder_schema_revisions(version,source_sha256,note) values('${name}','${fingerprint(sources[name])}','Reviewed first transition; historical baseline is recorded separately');`).join('\n');
 return `-- Approved first transition. No application, payroll, membership or attachment row is rewritten.
begin;
do $transition$
declare old_owner text; old_calculator text; owner_email text; email_matches integer; owner_ids uuid[]; old_condition text; expected_predicate text;
begin
 select prosrc into old_owner from pg_proc where oid=to_regprocedure('public.binder_is_access_owner()') and md5(pg_get_functiondef(oid))='${expected.owner}';
 select prosrc into old_calculator from pg_proc where oid=to_regprocedure('public.binder_hr_labor_amounts(timestamptz)') and md5(pg_get_functiondef(oid))='${expected.calculator}';
 if old_owner is null or old_calculator is null or to_regclass('public.binder_environment_owner') is not null then raise exception 'Reviewed baseline differs';end if;
 select count(*),min(m[1]) into email_matches,owner_email from regexp_matches(old_owner,$email$'([^'[:space:]@]+@[^'[:space:]@]+.[^'[:space:]@]+)'$email$,'g') r(m);
 if email_matches<>1 then raise exception 'Existing owner identity is ambiguous';end if;
 -- Approved owner linkage stays inside PostgreSQL; no account identifier is returned to the operator.
 select array_agg(id) into owner_ids from auth.users where lower(email)=lower(owner_email) and email_confirmed_at is not null;
 if coalesce(cardinality(owner_ids),0)<>1 then raise exception 'A unique verified existing owner is required';end if;
 ${statements.join('\n')}
 insert into public.binder_environment_owner(user_id) values(owner_ids[1]);
 if not exists(select 1 from public.binder_environment_owner where user_id=owner_ids[1]) then raise exception 'Owner preservation failed';end if;
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.binder_hr_labor_amounts(timestamptz)') and position('binder_legacy_insurance_exempt_v1' in prosrc)>0) then raise exception 'Legacy calculation bridge missing';end if;
 if not exists(select 1 from pg_proc where oid=to_regprocedure('public.binder_legacy_insurance_exempt_v1(text,text,text)') and not prosecdef and provolatile='i') then raise exception 'Private predicate attributes differ';end if;
 old_condition:=(regexp_match(old_calculator,$eligibility$${legacyPattern}$eligibility$,'i'))[1];
 if old_condition is null then raise exception 'Known legacy predicate required';end if;
 expected_predicate:=replace(replace(old_condition,$q$emp->>'id'$q$,'p_employee_id'),$q$emp->>'name'$q$,'p_employee_name');
 expected_predicate:=regexp_replace(expected_predicate,'\\mt\\M[[:space:]]+in','p_type in','i');
 expected_predicate:='select coalesce(('||expected_predicate||'),false)';
 if expected_predicate is distinct from (select prosrc from pg_proc where oid=to_regprocedure('public.binder_legacy_insurance_exempt_v1(text,text,text)')) then raise exception 'Legacy predicate was not preserved exactly';end if;
 ${journal}
exception when others then
 raise exception 'Binder first transition stopped; private details withheld' using errcode='P0001';
end $transition$;
commit;
select true as transition_completed,true as owner_preserved,true as legacy_predicate_preserved,false as business_rows_changed;
`;
}
export const PRODUCTION_TRANSITION_FILES=Object.freeze(files);
