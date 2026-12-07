import {loadCompanyTarget} from './company-targets.mjs';
import {emptyWorkspace} from '../app/empty-workspace.ts';

const literal=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
/** Prepare only. The reviewed initial-company operation is separate from deployment. */
export async function makeCompanySeed(siteId,ownerEmail,root=process.cwd()){
 const site=await loadCompanyTarget(root,siteId,'production');
 if(site.primary||typeof ownerEmail!=='string'||ownerEmail.length>254||! /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(ownerEmail))throw new Error('Company owner initialization rejected');
 const email=ownerEmail.toLowerCase();
 const finance={schemaVersion:1,contracts:[],invoices:[],bankAccounts:[],bankTransactions:[],allocations:[],creditOffsets:[],attachments:[]};
 return `-- NEW EMPTY COMPANY ONLY: ${site.siteId} / ${site.entry.projectRef}
-- No schema change, copied company records, deletion or Auth user creation.
begin;
lock table public.app_state, public.finance_state, public.authorized_users, public.binder_environment_owner in exclusive mode;
do $binder_company_bootstrap$
declare owner_id uuid;
begin
 if exists(select 1 from public.app_state) or exists(select 1 from public.finance_state) or exists(select 1 from public.authorized_users) or exists(select 1 from public.binder_environment_owner) then raise exception 'Empty new company required'; end if;
 if exists(select 1 from public.hr_insurance_documents) or exists(select 1 from public.hr_employee_profiles) or exists(select 1 from public.hr_insurance_name_links) or exists(select 1 from public.hr_audit) or exists(select 1 from public.finance_members) or exists(select 1 from public.finance_audit) or exists(select 1 from public.finance_attachments) or exists(select 1 from storage.objects) or exists(select 1 from storage.buckets where id<>'finance-evidence' or public) then raise exception 'Existing data blocks company initialization'; end if;
 if (select count(*) from auth.users)<>1 then raise exception 'Only the designated initial Google identity is permitted'; end if;
 select id into owner_id from auth.users where lower(email)='${email}' and email_confirmed_at is not null and raw_app_meta_data->>'provider'='google';
 if owner_id is null then raise exception 'Verified designated Google identity required'; end if;
 insert into public.binder_environment_owner(user_id) values(owner_id);
 insert into public.authorized_users(email,display_name,role,active) values('${email}','관리자','admin',true);
 insert into public.app_state(id,payload,updated_by) values(1,${literal(emptyWorkspace())},owner_id);
 insert into public.finance_state(id,payload,revision,updated_by) values(1,${literal(finance)},1,owner_id);
end $binder_company_bootstrap$;
commit;
`;
}
