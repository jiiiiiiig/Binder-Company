import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { FinanceSnapshot,StoredFinanceAttachment } from '../app/finance/store.ts';

const UID={owner:'00000000-0000-0000-0000-000000000001',editor:'00000000-0000-0000-0000-000000000002',viewer:'00000000-0000-0000-0000-000000000003',hr:'00000000-0000-0000-0000-000000000004',unverified:'00000000-0000-0000-0000-000000000005'};
const EMAIL={owner:'owner@example.invalid',editor:'finance-editor@example.invalid',viewer:'finance-viewer@example.invalid',hr:'hr-editor@example.invalid',unverified:'unverified@example.invalid'};
const blank=()=>({schemaVersion:1,contracts:[],invoices:[],bankAccounts:[],bankTransactions:[],allocations:[],creditOffsets:[],attachments:[]});
const fixture=()=>({...blank(),contracts:[{id:'C-1',name:'가상 계약',direction:'sale',counterparty:'가상 고객',startDate:'2026-10-30',totalAmount:1100,requiredDocuments:[],status:'active'}],bankAccounts:[{id:'B-1',name:'가상계좌',bankName:'가상은행',accountNumber:'0012345',active:true}],invoices:[{id:'I-1',direction:'sale',contractId:'C-1',counterparty:'가상 고객',itemName:'가상 용역',issueDate:'2026-10-30',supplyAmount:1000,vatAmount:100,totalAmount:1100,kind:'invoice',status:'issued'}],bankTransactions:[{id:'T-1',bankAccountId:'B-1',date:'2026-10-30',amount:1100,counterparty:'가상 고객'}],allocations:[{id:'A-1',invoiceId:'I-1',bankTransactionId:'T-1',amount:1100}]});
const offsetFixture=(cash=0)=>({...fixture(),invoices:[{...fixture().invoices[0],counterparty:'ＡＢＣ 고객',supplyAmount:100000,vatAmount:10000,totalAmount:110000},{...fixture().invoices[0],id:'I-2',counterparty:'abc　고객',kind:'credit',supplyAmount:-100000,vatAmount:-10000,totalAmount:-110000}],bankTransactions:cash?[{...fixture().bankTransactions[0],amount:cash}]:[],allocations:cash?[{...fixture().allocations[0],amount:cash}]:[],creditOffsets:[] as {id:string;invoiceId:string;creditInvoiceId:string;amount:number}[]});
async function setup(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email',current_setting('test.email',true))$$;
 grant usage on schema auth,storage to anon,authenticated;grant execute on all functions in schema auth to anon,authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
 alter table storage.objects enable row level security;grant select,insert,update,delete on storage.objects to anon,authenticated;
 create policy unrelated_broad_storage_policy on storage.objects for all to anon,authenticated using(true) with check(true);
 create table public.app_state(id integer primary key,payload jsonb);insert into app_state values(1,'{"secret":"preserve-existing-HR"}');
 create table public.authorized_users(email text,role text);insert into authorized_users values('hr-editor@example.invalid','admin');
 create table public.hr_insurance_documents(id integer primary key,amount integer);insert into hr_insurance_documents values(7,12345);
 create table public.hr_audit(id integer primary key,details jsonb);insert into hr_audit values(1,'{"event":"preserve-old-audit"}');
 create table public.hr_employee_profiles(employee_id text primary key,profile jsonb);insert into hr_employee_profiles values('E-old','{"mealExempt":200000}');
 create table public.hr_insurance_name_links(source_name text primary key,employee_id text);insert into hr_insurance_name_links values('legacy-alias','E-old');`);
 for(const key of Object.keys(UID) as (keyof typeof UID)[])await db.query('insert into auth.users values($1,$2,$3)',[UID[key],EMAIL[key],key==='unverified'?null:'2026-10-30T00:00:00Z']);
 const previousData=async()=>JSON.stringify((await db.query('select (select jsonb_agg(t) from app_state t) app,(select jsonb_agg(t) from authorized_users t) roles,(select jsonb_agg(t) from hr_insurance_documents t) hr,(select jsonb_agg(t) from hr_audit t) audit,(select jsonb_agg(t) from hr_employee_profiles t) profiles,(select jsonb_agg(t) from hr_insurance_name_links t) names')).rows);
 const untouched=await previousData();
 await db.exec(readFileSync(new URL('../supabase/migrations/20261030_finance.sql',import.meta.url),'utf8'));
 const after=await previousData();assert.equal(after,untouched,'all six existing BINDER/HR tables remain unchanged');
 return db;
}
async function asUser(db:PGlite,key:keyof typeof UID,email:string=EMAIL[key]){await db.exec('reset role');await db.query(`select set_config('test.uid',$1,false),set_config('test.email',$2,false)`,[UID[key],email]);await db.exec('set role authenticated');}
const save=async(db:PGlite,data:unknown,revision:number)=>(await db.query<{s:FinanceSnapshot}>('select binder_finance_save($1,$2) s',[JSON.stringify(data),revision])).rows[0].s;
const snapshot=async(db:PGlite)=>(await db.query<{s:FinanceSnapshot}>('select binder_finance_snapshot() s')).rows[0].s;
const member=async(db:PGlite,key:'editor'|'viewer',role=key,version=0,active=true)=>db.query('select binder_finance_member($1,$2,$3,$4)',[EMAIL[key],role,active,version]);
const prepare=async(db:PGlite,extra:{name?:string;mime?:string;size?:number;previous?:string}={})=>(await db.query<{a:StoredFinanceAttachment}>('select binder_finance_prepare_upload($1,$2,$3,$4,$5,$6,$7,$8) a',['contract','C-1','contract',extra.name??'contract.pdf',extra.mime??'application/pdf',extra.size??5,'a'.repeat(64),extra.previous??null])).rows[0].a;

test('Finance DB: additive schema, owner-only bootstrap, separate verified membership and atomic stale rejection',async()=>{
 const db=await setup();try{
  await asUser(db,'owner');assert.equal((await db.query('select * from finance_state')).rows.length,0);assert.equal((await db.query('select * from finance_members')).rows.length,0);
  const first=await snapshot(db);assert.equal(first.role,'owner');assert.equal(first.revision,0);assert.deepEqual(first.data,blank());
  const saved=await save(db,fixture(),0);assert.equal(saved.revision,1);assert.equal(saved.data.bankAccounts[0].accountNumber,'0012345');
  await assert.rejects(save(db,fixture(),0),/먼저 저장/);assert.equal((await snapshot(db)).revision,1);
  await assert.rejects(db.exec(`update finance_state set payload='{}'`),/permission denied/);
  assert.equal((await db.query('select * from finance_audit')).rows.length,1);
  await member(db,'editor');await member(db,'viewer');
  await asUser(db,'editor');assert.equal((await snapshot(db)).role,'editor');await save(db,fixture(),1);
  await assert.rejects(member(db,'viewer','editor',1),/관리자/);
  await asUser(db,'viewer');assert.equal((await snapshot(db)).role,'viewer');assert.equal((await db.query('select * from finance_state')).rows.length,1);assert.equal((await db.query('select * from finance_audit')).rows.length,0);
  await assert.rejects(save(db,fixture(),2),/권한/);
  await asUser(db,'hr');assert.equal((await db.query<{r:string|null}>('select binder_finance_role() r')).rows[0].r,null);assert.equal((await db.query('select * from finance_state')).rows.length,0);await assert.rejects(snapshot(db),/권한/);
  await asUser(db,'hr',EMAIL.owner);assert.equal((await db.query<{r:string|null}>('select binder_finance_role() r')).rows[0].r,null,'JWT email cannot override auth.users verified identity');
  await asUser(db,'unverified');assert.equal((await db.query<{r:string|null}>('select binder_finance_role() r')).rows[0].r,null);
  await asUser(db,'owner');await member(db,'editor','editor',1,false);
  await assert.rejects(member(db,'editor','editor',1,true),/먼저 변경/);
  await asUser(db,'editor');await assert.rejects(snapshot(db),/권한/);
  await db.exec('reset role');await db.exec(`select set_config('test.uid','',false);set role authenticated`);await assert.rejects(snapshot(db),/권한/);
 }finally{await db.close();}
});

test('Finance DB: immutable UUID original, pending quarantine, strict RLS despite existing permissive policies and recoverable trash',async()=>{
 const db=await setup();try{
  await asUser(db,'owner');await save(db,fixture(),0);await member(db,'editor');await member(db,'viewer');
  await assert.rejects(prepare(db,{name:'../bad.pdf'}),/형식/);await assert.rejects(prepare(db,{mime:'text/html'}),/형식/);await assert.rejects(prepare(db,{size:20971521}),/형식/);
  const pending=await prepare(db);assert.match(pending.path,/^finance\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/);assert.equal(pending.status,'pending');
  // Supabase standard upload probes INSERT permissions before size exists, then
  // completes the object with authoritative metadata. Do not confuse these phases.
  assert.equal((await db.query<{allowed:boolean}>('select binder_finance_upload_allowed($1,$2) allowed',[pending.path,JSON.stringify({mimetype:'application/pdf',contentLength:5})])).rows[0].allowed,true);
  assert.equal((await db.query<{allowed:boolean}>('select binder_finance_upload_allowed($1,$2) allowed',[pending.path,JSON.stringify({mimetype:'application/pdf'})])).rows[0].allowed,true);
  assert.equal((await db.query<{allowed:boolean}>('select binder_finance_upload_allowed($1,$2) allowed',[pending.path,null])).rows[0].allowed,true);
  assert.equal((await db.query<{allowed:boolean}>('select binder_finance_upload_allowed($1,$2) allowed',[pending.path,JSON.stringify({mimetype:'text/html',contentLength:5})])).rows[0].allowed,false);
  assert.equal((await db.query<{allowed:boolean}>('select binder_finance_upload_allowed($1,$2) allowed',[pending.path,JSON.stringify({mimetype:'application/pdf',contentLength:6})])).rows[0].allowed,false);
  await db.exec('begin');await db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['finance-evidence',pending.path,JSON.stringify({mimetype:'application/pdf',contentLength:5})]);
  await assert.rejects(db.query('select binder_finance_finalize_upload($1)',[pending.id]),/일치/);await db.exec('rollback');
  await assert.rejects(db.query('select binder_finance_download($1)',[pending.id]),/권한/);await assert.rejects(db.query('select binder_finance_finalize_upload($1)',[pending.id]),/일치/);
  await assert.rejects(db.query('select binder_finance_attachment_status($1,$2,$3)',[pending.id,'trashed',1]),/업로드/);
  await assert.rejects(db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['finance-evidence','forged/path.pdf',JSON.stringify({size:5,mimetype:'application/pdf'})]),/row-level security/);
  await assert.rejects(db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['finance-evidence',pending.path,JSON.stringify({size:6,mimetype:'application/pdf'})]),/row-level security/);
  await asUser(db,'editor');await assert.rejects(db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['finance-evidence',pending.path,JSON.stringify({size:5,mimetype:'application/pdf'})]),/row-level security/);
  await asUser(db,'owner');await db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['finance-evidence',pending.path,JSON.stringify({size:5,mimetype:'application/pdf'})]);
  const active=(await db.query<{a:StoredFinanceAttachment}>('select binder_finance_finalize_upload($1) a',[pending.id])).rows[0].a;assert.equal(active.status,'active');assert.equal(active.revision,2);
  const updated=await db.query(`update storage.objects set metadata='{"size":9}' where name=$1 returning *`,[active.path]);assert.equal(updated.rows.length,0);
  const deleted=await db.query('delete from storage.objects where name=$1 returning *',[active.path]);assert.equal(deleted.rows.length,0);
  const forged={...fixture(),attachments:[{id:'forged',path:'wrong-bucket/secret',status:'active'}]};const saved=await save(db,forged,1);assert.equal(saved.data.attachments[0].id,active.id);assert.equal(saved.data.attachments[0].path,active.path);
  await asUser(db,'viewer');assert.equal((await db.query('select * from storage.objects')).rows.length,1);await db.query('select binder_finance_download($1)',[active.id]);await assert.rejects(prepare(db),/권한/);
  await asUser(db,'hr');assert.equal((await db.query('select * from storage.objects')).rows.length,0);await assert.rejects(db.query('select binder_finance_download($1)',[active.id]),/권한/);
  await asUser(db,'owner');const trashed=(await db.query<{a:StoredFinanceAttachment}>('select binder_finance_attachment_status($1,$2,$3) a',[active.id,'trashed',2])).rows[0].a;assert.equal(trashed.status,'trashed');
  await assert.rejects(db.query('select binder_finance_attachment_status($1,$2,$3)',[active.id,'active',2]),/먼저 변경/);
  await asUser(db,'viewer');assert.equal((await db.query('select * from storage.objects')).rows.length,0);await assert.rejects(db.query('select binder_finance_download($1)',[active.id]),/권한/);
  await asUser(db,'owner');await db.query('select binder_finance_download($1)',[active.id]);await db.query('select binder_finance_attachment_status($1,$2,$3)',[active.id,'active',3]);
  const replacement=await prepare(db,{previous:active.id});assert.equal(replacement.version,2);assert.notEqual(replacement.path,active.path);assert.equal((await db.query('select * from storage.objects')).rows.length,1,'replacement never overwrites old bytes');
  await db.exec(`reset role;select set_config('test.uid','',false);set role anon`);assert.equal((await db.query('select * from storage.objects')).rows.length,0);await assert.rejects(db.query('select binder_finance_snapshot()'),/permission denied/);
 }finally{await db.close();}
});

test('Finance DB: signed credits, duplicate imports, pending-parent races and retained trash metadata',async()=>{
 const db=await setup();try{
  await asUser(db,'owner');
  const credit={...fixture(),invoices:[{...fixture().invoices[0],kind:'credit',supplyAmount:-1000,vatAmount:-100,totalAmount:-1100}],bankTransactions:[{...fixture().bankTransactions[0],amount:-1100}]};
  assert.equal((await save(db,credit,0)).revision,1);
  await assert.rejects(save(db,{...credit,invoices:[{...credit.invoices[0],totalAmount:1100,supplyAmount:1000,vatAmount:100}]},1),/금액/);
  await assert.rejects(save(db,{...fixture(),allocations:[],invoices:[{...fixture().invoices[0],approvalNumber:'AB-123'},{...fixture().invoices[0],id:'I-2',approvalNumber:'ab 123'}]},1),/승인번호/);
  await assert.rejects(save(db,{...fixture(),allocations:[],bankTransactions:[{...fixture().bankTransactions[0],source:{fingerprint:'file:1'}},{...fixture().bankTransactions[0],id:'T-2',source:{fingerprint:' file:1 '}}]},1),/원본 행/);
  const pending=await prepare(db);await save(db,blank(),1);
  await db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['finance-evidence',pending.path,JSON.stringify({size:5,mimetype:'application/pdf'})]);
  await assert.rejects(db.query('select binder_finance_finalize_upload($1)',[pending.id]),/연결 자료/);
  await save(db,fixture(),2);await db.query('select binder_finance_finalize_upload($1)',[pending.id]);
  const second=await prepare(db,{previous:pending.id});await db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['finance-evidence',second.path,JSON.stringify({size:5,mimetype:'application/pdf'})]);await db.query('select binder_finance_finalize_upload($1)',[second.id]);
  await db.query('select binder_finance_attachment_status($1,$2,$3)',[pending.id,'trashed',2]);await member(db,'viewer');await asUser(db,'viewer');
  const visible=(await snapshot(db)).data.attachments;assert.equal(visible.length,1);assert.equal(visible[0].id,second.id);assert.equal(visible[0].previousAttachmentId,undefined,'hidden historical metadata does not leak into partial viewer snapshots');
  await asUser(db,'owner');await db.query('select binder_finance_attachment_status($1,$2,$3)',[second.id,'trashed',2]);await save(db,blank(),3);
  assert.equal((await snapshot(db)).data.attachments.length,2,'inactive originals are retained after parent removal');
  await assert.rejects(db.query('select binder_finance_attachment_status($1,$2,$3)',[second.id,'active',3]),/연결 자료/);
  await assert.rejects(db.query(`update finance_attachments set path='forged' where id=$1`,[second.id]),/permission denied/);
 }finally{await db.close();}
});

test('Finance DB: server money/reference checks, attachment parent deletion guard and observed capacity reservation',async()=>{
 const db=await setup();try{
  await asUser(db,'owner');
  await assert.rejects(save(db,{...fixture(),schemaVersion:undefined},0),/형식/);
  await assert.rejects(save(db,{...fixture(),invoices:[{...fixture().invoices[0],totalAmount:1100.5}]},0),/정수/);
  await assert.rejects(save(db,{...fixture(),allocations:[{...fixture().allocations[0],amount:1101}]},0),/초과/);
  await assert.rejects(save(db,{...fixture(),bankTransactions:[{...fixture().bankTransactions[0],amount:-1100}]},0),/연결/);
  await save(db,fixture(),0);const a=await prepare(db);
  await db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['finance-evidence',a.path,JSON.stringify({size:5,mimetype:'application/pdf'})]);await db.query('select binder_finance_finalize_upload($1)',[a.id]);
  await assert.rejects(save(db,blank(),1),/첨부/);
  await db.exec('reset role');await db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',['other','existing',JSON.stringify({size:943718400,mimetype:'application/pdf'})]);
  await asUser(db,'owner');await assert.rejects(prepare(db),/저장공간/);
  const other=await db.query('select * from storage.objects where bucket_id=$1',['other']);assert.equal(other.rows.length,1,'finance restrictive policies do not alter other bucket access');
 }finally{await db.close();}
});

test('Finance DB: optional legacy creditOffsets and full unpaid correction use explicit offsets without bank transactions',async()=>{
 const db=await setup();try{
  await asUser(db,'owner');const legacy={...fixture(),creditOffsets:undefined};assert.deepEqual((await save(db,legacy,0)).data.creditOffsets,[]);
  const next={...offsetFixture(),creditOffsets:[{id:'O-1',invoiceId:'I-1',creditInvoiceId:'I-2',amount:110000}]};
  const saved=await save(db,next,1);assert.deepEqual(saved.data.creditOffsets,next.creditOffsets);assert.equal(saved.data.bankTransactions.length,0);assert.equal(saved.data.allocations.length,0);
  const audit=(await db.query<{a:{revision:number;payload:import('../app/finance/model.ts').FinanceData}}>('select after_value a from finance_audit where action=$1 order by created_at desc limit 1',['state.save'])).rows[0].a;
  assert.deepEqual(audit.payload.creditOffsets,next.creditOffsets,'server audit includes the exact offset payload');
 }finally{await db.close();}
});

test('Finance DB: partially paid correction offsets only the unpaid amount and leaves a real refund balance',async()=>{
 const db=await setup();try{
  await asUser(db,'owner');const partial={...offsetFixture(33000),creditOffsets:[{id:'O-1',invoiceId:'I-1',creditInvoiceId:'I-2',amount:77000}]};
  await save(db,partial,0);
  await assert.rejects(save(db,{...partial,creditOffsets:[{...partial.creditOffsets[0],amount:77001}]},1),/상계 합계/);
  const refunded={...partial,bankTransactions:[...partial.bankTransactions,{...fixture().bankTransactions[0],id:'T-2',amount:-33000}],allocations:[...partial.allocations,{id:'A-2',invoiceId:'I-2',bankTransactionId:'T-2',amount:33000}]};
  assert.equal((await save(db,refunded,1)).revision,2);
  await assert.rejects(save(db,{...refunded,allocations:[...partial.allocations,{id:'A-2',invoiceId:'I-2',bankTransactionId:'T-2',amount:33001}]},2),/상계 합계/);
 }finally{await db.close();}
});

test('Finance DB: paid correction cannot hide refund with offsets; malformed and unrelated offsets are rejected',async()=>{
 const db=await setup();try{
  await asUser(db,'owner');const paid={...offsetFixture(110000),creditOffsets:[{id:'O-1',invoiceId:'I-1',creditInvoiceId:'I-2',amount:1}]};
  await assert.rejects(save(db,paid,0),/상계 합계/);
  const offset={id:'O-1',invoiceId:'I-1',creditInvoiceId:'I-2',amount:110000},valid={...offsetFixture(),creditOffsets:[offset]};
  for(const amount of [0,-1,110000.5])await assert.rejects(save(db,{...valid,creditOffsets:[{...offset,amount}]},0));
  await assert.rejects(save(db,{...valid,creditOffsets:[offset,{...offset,id:'O-2'}]},0),/한 행/);
  await assert.rejects(save(db,{...valid,creditOffsets:[{...offset,creditInvoiceId:'missing'}]},0),/감액 상계/);
  await assert.rejects(save(db,{...valid,creditOffsets:[{...offset,invoiceId:'I-2',creditInvoiceId:'I-1'}]},0),/감액 상계/);
  for(const changed of [{counterparty:'다른 거래처'},{direction:'purchase',contractId:undefined},{status:'canceled'}])await assert.rejects(save(db,{...valid,invoices:[valid.invoices[0],{...valid.invoices[1],...changed}]},0),/감액 상계/);
  await assert.rejects(save(db,{...valid,creditOffsets:null},0),/목록/);
  assert.equal((await snapshot(db)).revision,0,'all rejected writes are atomic');
 }finally{await db.close();}
});

test('Finance DB: individually safe amounts cannot overflow aggregate, recurring or net forecast displays',async()=>{
 const db=await setup();try{
  await asUser(db,'owner');const max=Number.MAX_SAFE_INTEGER,base={...fixture(),allocations:[],bankTransactions:[],invoices:[]};
  const largeInvoice={...fixture().invoices[0],supplyAmount:max,vatAmount:0,totalAmount:max};
  await assert.rejects(save(db,{...base,invoices:[largeInvoice,{...largeInvoice,id:'I-2'}]},0),/전체 합계/);
  const largeTransaction={...fixture().bankTransactions[0],amount:max};await assert.rejects(save(db,{...base,bankTransactions:[largeTransaction,{...largeTransaction,id:'T-2',amount:-max}]},0),/전체 합계/);
  const largeContract={...fixture().contracts[0],totalAmount:max};await assert.rejects(save(db,{...base,contracts:[largeContract,{...largeContract,id:'C-2'}]},0),/전체 합계/);
  await assert.rejects(save(db,{...base,contracts:[{...fixture().contracts[0],recurrence:{intervalMonths:1,dayOfMonth:25,amount:Math.floor(max/12)+1}}]},0),/연간 예상/);
  await assert.rejects(save(db,{...base,invoices:[{...largeInvoice,kind:'credit',supplyAmount:-(Math.floor(max/2)+1),totalAmount:-(Math.floor(max/2)+1)}]},0),/연간 예상/);
  await assert.rejects(save(db,{...base,contracts:[{...largeContract,schedule:[],expectedDate:'2027-01-01'}],invoices:[{...largeInvoice,supplyAmount:1,totalAmount:1}]},0),/연간 예상/);
  await assert.rejects(save(db,{...base,contracts:[{...fixture().contracts[0],recurrence:{intervalMonths:0,dayOfMonth:25,amount:1}}]},0),/반복 계약/);
  assert.equal((await snapshot(db)).revision,0);assert.equal((await save(db,{...base,invoices:[largeInvoice]},0)).revision,1,'safe aggregate boundary remains valid');
 }finally{await db.close();}
});
