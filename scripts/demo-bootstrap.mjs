import {createHash} from 'node:crypto';
import {makeFreshSchema} from '../build/fresh-schema.mjs';
export const SYNTHETIC_DOMAIN='demo.invalid';
export const SYNTHETIC_CONTRACT='SYNTHETIC_CONTRACT';
export function demoPayloads(){
 const months=Array.from({length:12},(_,index)=>`2026-${String(index+1).padStart(2,'0')}`);
 const employee={id:'SYNTHETIC_EMPLOYEE',name:'민준',department:'연구개발팀',joined:'2026-01',left:null,salaries:Object.fromEntries(months.map(month=>[month,1000])),fixed:[],insuranceExemptions:[]};
 const project={id:'SYNTHETIC_PROJECT',alias:'센서 개발',name:'차세대 센서 개발',status:'참여중',role:'주관',threeFive:false,lead:'미래연구센터',ourLead:'김민준',number:'DEMO-2026-001',program:'기술개발 지원사업',ministry:'산업지원부',agency:'미래연구센터',agencyMemo:'',submission:'',payment:'',accounting:'',accountingMemo:'',start:'2026-01',end:'2026-12',governmentTotal:100000,ourGovernment:100000,participants:'김민준',sales:0,employment:0,multiplier:false,laborMethod:'legacy',includeRetirement:false,phases:[{id:'SYNTHETIC_PHASE',label:'1차년도',start:'2026-01',end:'2026-12',cashBudget:100000,inkindBudget:0,laborCashBudget:100000,laborInkindBudget:0,laborCarryoverCashBudget:0,laborChecks:{}}],allocations:[{employeeId:employee.id,kind:'현금',rates:Object.fromEntries(months.map(month=>[month,10]))}],lines:[]};
 const hr={employees:[employee],projects:[project],history:[],notifications:[],settings:{employmentDepartureVersion:1,participationRangeVersion:1}};
 const finance={schemaVersion:1,contracts:[{id:SYNTHETIC_CONTRACT,name:'장비 공급 계약',direction:'sale',counterparty:'미래테크',startDate:'2026-01-01',totalAmount:10000,requiredDocuments:['계약서'],status:'active'}],invoices:[],bankAccounts:[],bankTransactions:[],allocations:[],creditOffsets:[],attachments:[]};
 return {hr,finance};
}
export async function makeDemoSchema(root=process.cwd()){
 return '-- FRESH DEMO ONLY. Example rows are generated separately.\n'+await makeFreshSchema(root);
}
const literal=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
export function makeDemoSeed(){const {hr,finance}=demoPayloads();return `-- SYNTHETIC DEMO ONLY. No deletion, reset, or external Auth user creation.\nbegin;
do $$ begin
 if exists(select 1 from public.app_state) or exists(select 1 from public.finance_state) or exists(select 1 from public.authorized_users) or exists(select 1 from public.binder_environment_owner) then raise exception 'Empty new demo data required'; end if;
 if exists(select 1 from public.hr_insurance_documents) or exists(select 1 from public.hr_employee_profiles) or exists(select 1 from public.hr_insurance_name_links) or exists(select 1 from public.hr_audit) or exists(select 1 from public.finance_members) or exists(select 1 from public.finance_audit) or exists(select 1 from public.finance_attachments) or exists(select 1 from storage.objects) or exists(select 1 from storage.buckets where id<>'finance-evidence') then raise exception 'Existing application or file data blocks demo initialization'; end if;
 if (select count(*) from auth.users)<>5 or (select count(distinct lower(email)) from auth.users)<>5 or exists(select 1 from auth.users where lower(email) not in ('binder-owner@demo.invalid','binder-editor@demo.invalid','binder-viewer@demo.invalid','binder-outsider@demo.invalid','binder-unverified@demo.invalid')) then raise exception 'Exactly the approved synthetic Auth fixtures are required'; end if;
 if exists(select 1 from auth.users where lower(email)<>'binder-unverified@demo.invalid' and email_confirmed_at is null) or exists(select 1 from auth.users where lower(email)='binder-unverified@demo.invalid' and email_confirmed_at is not null) then raise exception 'Synthetic verification states do not match'; end if;
end $$;
insert into public.binder_environment_owner(user_id) select id from auth.users where lower(email)='binder-owner@demo.invalid';
insert into public.authorized_users(email,display_name,role,active) select lower(email),'데모 사용자',case when lower(email)='binder-owner@demo.invalid' then 'admin' when lower(email)='binder-viewer@demo.invalid' then 'viewer' else 'editor' end,true from auth.users where lower(email) in ('binder-owner@demo.invalid','binder-editor@demo.invalid','binder-viewer@demo.invalid','binder-unverified@demo.invalid');
insert into public.app_state(id,payload,updated_by) select 1,${literal(hr)},id from auth.users where lower(email)='binder-owner@demo.invalid';
insert into public.finance_state(id,payload,revision,updated_by) select 1,${literal(finance)},1,id from auth.users where lower(email)='binder-owner@demo.invalid';
insert into public.finance_members(email,role,updated_by) select 'binder-editor@demo.invalid','editor',id from auth.users where lower(email)='binder-owner@demo.invalid';
insert into public.finance_members(email,role,updated_by) select 'binder-viewer@demo.invalid','viewer',id from auth.users where lower(email)='binder-owner@demo.invalid';
commit;\n`;}
export function contentDigest(data){return createHash('sha256').update(data).digest('hex');}
