import {loadCompanyTarget} from './company-targets.mjs';
import {emptyWorkspace} from '../app/empty-workspace.ts';
import {demoPayloads} from '../scripts/demo-bootstrap.mjs';
export const COMPANY_PROBE_ROLES=['owner','editor','viewer','outsider','unverified'];
const uuid=value=>/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value||'');
const literal=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
export async function companyFixturePlan(siteId,fixture,ownerEmail,root=process.cwd()){
 const site=await loadCompanyTarget(root,siteId,'production');
 if(site.primary||!uuid(fixture?.runId)||!uuid(fixture?.attachmentId)||fixture.projectRef!==site.entry.projectRef||fixture.origin!=='binder-company-fixture-v1'||fixture.freshOnly!==true||fixture.contractId!=='BINDER_PROBE_'+fixture.runId||fixture.path!==`finance/${fixture.runId}/${fixture.attachmentId}.png`||!/^[a-f0-9]{64}$/.test(fixture.checksum||'')||!Number.isSafeInteger(fixture.size)||fixture.size<1||fixture.size>1024||! /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(ownerEmail||''))throw Error('Disposable company fixture scope rejected');
 const emails=Object.fromEntries(COMPANY_PROBE_ROLES.map(role=>[role,`binder-${role}.${fixture.runId}@company-probe.invalid`]));
 const inList=Object.values(emails).map(email=>`'${email}'`).join(',');
 const realOwner=ownerEmail.toLowerCase(),fixtureOwner=`(select id from auth.users where email='${emails.owner}')`;
 const hr={...emptyWorkspace(),companyProbeRunId:fixture.runId};
 const finance={...demoPayloads().finance,contracts:[{...demoPayloads().finance.contracts[0],id:fixture.contractId,name:'접근 검사',counterparty:'검사 거래처'}]};
 const noExtra=`if exists(select 1 from public.hr_insurance_documents) or exists(select 1 from public.hr_employee_profiles) or exists(select 1 from public.hr_insurance_name_links) or exists(select 1 from public.hr_audit) or exists(select 1 from storage.buckets where id<>'finance-evidence' or public) then raise exception 'Unexpected records block fixture operation';end if;`;
 const fixtureDownloadAudit=`actor_id=${fixtureOwner} and actor_email='${emails.owner}' and action='attachment.download.request' and target='${fixture.attachmentId}' and before_value is null and after_value=jsonb_build_object('path','${fixture.path}','version',1)`;
 const identities=`if (select count(*) from auth.users)<>6 or (select count(*) from auth.users where email='${realOwner}' and email_confirmed_at is not null and raw_app_meta_data->>'provider'='google')<>1 or (select count(*) from auth.users where email in (${inList}) and raw_app_meta_data->>'binder_company_probe'='${fixture.runId}')<>5 then raise exception 'Exact disposable identities and designated Google owner required';end if;
 if exists(select 1 from auth.users where email in (${inList}) and ((email='${emails.unverified}')<>(email_confirmed_at is null))) then raise exception 'Fixture verification states differ';end if;`;
 const lock='lock table public.app_state,public.finance_state,public.authorized_users,public.binder_environment_owner,public.finance_members,public.finance_attachments in exclusive mode;';
 const prefix=`-- SS additional-company fixtures only: ${site.entry.projectRef} / ${fixture.runId}\nbegin;\n${lock}\n`;
 const seed=prefix+`do $company_fixture$ begin
 ${noExtra}${identities}
 if exists(select 1 from public.finance_audit) then raise exception 'Existing audit blocks fixture setup';end if;
 if exists(select 1 from public.app_state) or exists(select 1 from public.finance_state) or exists(select 1 from public.authorized_users) or exists(select 1 from public.binder_environment_owner) or exists(select 1 from public.finance_members) or exists(select 1 from public.finance_attachments) or exists(select 1 from storage.objects) then raise exception 'Empty unpublished company required';end if;
 end $company_fixture$;
 insert into public.binder_environment_owner(user_id) values(${fixtureOwner});
 insert into public.authorized_users(email,display_name,role,active) select email,'검사 계정',case when email='${emails.owner}' then 'admin' when email='${emails.viewer}' then 'viewer' else 'editor' end,true from auth.users where email in ('${emails.owner}','${emails.editor}','${emails.viewer}','${emails.unverified}');
 insert into public.app_state(id,payload,updated_by) values(1,${literal(hr)},${fixtureOwner});
 insert into public.finance_state(id,payload,revision,updated_by) values(1,${literal(finance)},1,${fixtureOwner});
 insert into public.finance_members(email,role,updated_by) values('${emails.editor}','editor',${fixtureOwner}),('${emails.viewer}','viewer',${fixtureOwner});
 insert into public.finance_attachments(id,entity_type,entity_id,document_type,path,file_name,mime_type,size,checksum,version,status,created_by) values('${fixture.attachmentId}','contract','${fixture.contractId}','검사 파일','${fixture.path}','access-check.png','image/png',${fixture.size},'${fixture.checksum}',1,'active',${fixtureOwner});
 commit;select true as company_fixtures_created;\n`;
 const guard=`${noExtra}${identities}
 if exists(select 1 from public.finance_audit where not (${fixtureDownloadAudit}) or actor_id is null or actor_email is null or action is null or target is null or after_value is null) or (select count(*) from public.finance_audit)>1 then raise exception 'Unexpected audit blocks fixture cleanup';end if;
 if (select count(*) from public.app_state)<>1 or not exists(select 1 from public.app_state where id=1 and payload=${literal(hr)}) or (select count(*) from public.finance_state)<>1 or not exists(select 1 from public.finance_state where id=1 and payload=${literal(finance)} and revision=1) then raise exception 'Changed business state blocks cleanup';end if;
 if (select count(*) from public.authorized_users)<>4 or exists(select 1 from public.authorized_users where email not in ('${emails.owner}','${emails.editor}','${emails.viewer}','${emails.unverified}')) or (select count(*) from public.finance_members)<>2 or exists(select 1 from public.finance_members where email not in ('${emails.editor}','${emails.viewer}')) or (select count(*) from public.binder_environment_owner)<>1 or not exists(select 1 from public.binder_environment_owner where user_id=${fixtureOwner}) then raise exception 'Changed access records block cleanup';end if;
 if (select count(*) from public.finance_attachments)<>1 or not exists(select 1 from public.finance_attachments where id='${fixture.attachmentId}' and path='${fixture.path}' and checksum='${fixture.checksum}' and entity_id='${fixture.contractId}' and status='active') or exists(select 1 from storage.objects where bucket_id<>'finance-evidence' or name<>'${fixture.path}') or (select count(*) from storage.objects)>1 then raise exception 'Unexpected files block cleanup';end if;`;
 const cleanup=prefix+`do $company_fixture$ begin ${guard} end $company_fixture$;
 delete from public.finance_audit where ${fixtureDownloadAudit};
 delete from public.finance_attachments where id='${fixture.attachmentId}';
 delete from public.finance_members where email in ('${emails.editor}','${emails.viewer}');
 delete from public.finance_state where id=1 and payload=${literal(finance)};
 delete from public.app_state where id=1 and payload=${literal(hr)};
 delete from public.authorized_users where email in (${inList});
 delete from public.binder_environment_owner where user_id=${fixtureOwner};
 -- Storage and Auth fixtures are removed only through their APIs, by exact receipt IDs.
 commit;select true as company_fixture_rows_removed;\n`;
 const verify=prefix+`do $company_fixture$ begin ${guard} end $company_fixture$;rollback;select true as company_fixture_guard_verified;\n`;
 return {seed,cleanup,verify,emails,projectRef:site.entry.projectRef};
}
