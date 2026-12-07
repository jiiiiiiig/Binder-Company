type FixtureHistory={id:string;createdAt?:string;updatedAt?:string;detail?:string;actorId?:string;actorName?:string;category?:string;target?:string;revisions?:import('../app/workspace-revisions.ts').ItemRevision[];pageChanges?:unknown[];nested?:unknown};
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { collectProjectInfoRevisions } from '../app/project-info-history.ts';
const userId='20261123-0000-4000-8000-000000000001';
export async function legacyWorkspaceDatabase(){
 const db=new PGlite();await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email',current_setting('test.email',true))$$;
 grant usage on schema auth,storage to anon,authenticated;grant execute on all functions in schema auth to anon,authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
 alter table storage.objects enable row level security;grant select,insert,update,delete on storage.objects to anon,authenticated;`);
 const plan=JSON.parse(readFileSync('supabase/schema-plan.json','utf8'));for(const name of plan.baselineOrder.filter((name:string)=>!['20261123_workspace_save_boundary.sql','20261125_workspace_guard_performance.sql','20261203_workspace_history_streaming.sql'].includes(name)))await db.exec(readFileSync('supabase/migrations/'+name,'utf8'));
 await db.query("insert into auth.users values($1,'owner@example.invalid',now())",[userId]);await db.exec("insert into public.authorized_users(email,role) values('owner@example.invalid','admin')");await db.query('insert into public.binder_environment_owner(user_id) values($1)',[userId]);
 return db;
}
export async function workspaceOwner(db:PGlite){await db.query("select set_config('test.uid',$1,false),set_config('test.email','owner@example.invalid',false)",[userId]);await db.exec('set role authenticated');}
export const workspaceFixture=()=>({employees:[],projects:[{id:'fixture-project',alias:'검사과제',name:'원래 과제명',number:'CHECK-01',phases:[{id:'phase',label:'1차년도',start:'2026-01',end:'2026-12',cashBudget:0,inkindBudget:0,laborChecks:{}}],allocations:[],lines:[]}],history:[] as FixtureHistory[]});
test('existing schema reproduces a legacy whole-row save erasing a newer project title, number and history',async()=>{
 const db=await legacyWorkspaceDatabase();try{
  const stale=workspaceFixture(),newer=structuredClone(stale);newer.projects[0].name='수정된 과제명';newer.projects[0].number='CHECK-02';newer.history=[{id:'confirmed-save',updatedAt:'2026-11-23T00:00:01.000Z'}];
  await db.query("insert into public.app_state(id,payload,updated_at,updated_by) values(1,$1,'2026-11-23T00:00:01Z',$2)",[JSON.stringify(newer),userId]);await workspaceOwner(db);
  await db.query("update public.app_state set payload=$1,updated_at='2026-11-23T00:00:02Z',updated_by=$2 where id=1",[JSON.stringify(stale),userId]);
  const value=(await db.query<{payload:typeof stale}>('select payload from public.app_state where id=1')).rows[0].payload;
  assert.equal(value.projects[0].name,stale.projects[0].name);assert.equal(value.projects[0].number,stale.projects[0].number);assert.equal(value.history.length,0);
 }finally{await db.close();}
});
test('guard refuses history tampering and wrong actors, and retains the existing500-entry window',async()=>{
 const db=await legacyWorkspaceDatabase();try{
  const initial=workspaceFixture();initial.history=Array.from({length:500},(_,i)=>({id:'prior-'+i,updatedAt:'2026-11-22T00:00:00Z',detail:'보관 요약'}));
  const t0='2026-11-23T00:00:00.000Z',t1='2026-11-23T00:00:01.000Z';await db.query('insert into public.app_state(id,payload,updated_at,updated_by) values(1,$1,$2,$3)',[JSON.stringify(initial),t0,userId]);await db.exec(proposal());await workspaceOwner(db);
  const next=structuredClone(initial);next.projects[0].number='CHECK-02';const saved=revised(initial,next,t1);
  const tampered=structuredClone(saved);tampered.history[1].detail='변경된 과거 요약';
  const write=(payload:typeof saved,actor=userId)=>db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(payload),t1,actor]);
  await assert.rejects(write(tampered),(e:unknown)=>(e as {code?:string}).code==='PT409');
  const forged=structuredClone(saved);forged.history[0].actorId='20261123-0000-4000-8000-000000000002';await assert.rejects(write(forged),(e:unknown)=>(e as {code?:string}).code==='PT422');
  await write(saved);const value=(await db.query<{payload:typeof saved}>('select payload from public.app_state')).rows[0].payload;assert.equal(value.history.length,500);assert.equal(value.history[0].id,'protected-save');assert.equal(value.history[1].id,'prior-0');assert.equal(value.history.at(-1)!.id,'prior-498');
 }finally{await db.close();}
});
test('guard setup stops instead of replacing an unrecognized existing database function',async()=>{
 const db=await legacyWorkspaceDatabase();try{
  await db.exec(proposal());const definition=(await db.query<{definition:string}>("select pg_get_functiondef('public.binder_guard_workspace_write_v1()'::regprocedure) as definition")).rows[0].definition;
  await db.exec(definition.replace('Workspace write identity rejected','Changed guard body'));
  const before=(await db.query<{body:string}>("select prosrc as body from pg_proc where oid='public.binder_guard_workspace_write_v1()'::regprocedure")).rows[0].body;
  await assert.rejects(db.exec(proposal()));await db.exec('rollback');assert.equal((await db.query<{body:string}>("select prosrc as body from pg_proc where oid='public.binder_guard_workspace_write_v1()'::regprocedure")).rows[0].body,before);
 }finally{await db.close();}
});
const proposal=()=>readFileSync('supabase/migrations/20261123_workspace_save_boundary.sql','utf8');
function revised(before:ReturnType<typeof workspaceFixture>,after:ReturnType<typeof workspaceFixture>,time:string,id='protected-save'){
 return {...after,history:[{id,createdAt:time,updatedAt:time,actorId:userId,actorName:'검사 관리자',category:'과제정보',target:'page-save:projects',revisions:collectProjectInfoRevisions(before.projects,after.projects),pageChanges:[]},...before.history].slice(0,500)};
}
test('approved DB guard preserves existing values and history while rejecting legacy, stale and unaudited writes',async()=>{
 const db=await legacyWorkspaceDatabase();try{
  const initial=workspaceFixture(),t0='2026-11-23T00:00:00.000Z',t1='2026-11-23T00:00:01.000Z',t2='2026-11-23T00:00:02.000Z';
  await db.query('insert into public.app_state(id,payload,updated_at,updated_by) values(1,$1,$2,$3)',[JSON.stringify(initial),t0,userId]);
  const original=JSON.stringify((await db.query('select payload,updated_at,updated_by from public.app_state')).rows);await db.exec(proposal());assert.equal(JSON.stringify((await db.query('select payload,updated_at,updated_by from public.app_state')).rows),original);await workspaceOwner(db);
  const changed=structuredClone(initial);changed.projects[0].name='수정된 과제명';changed.projects[0].number='CHECK-02';
  await assert.rejects(db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(changed),t1,userId]),(e:unknown)=>(e as {code?:string}).code==='PT412');
  const saved=revised(initial,changed,t1);
  const duplicated={...saved,employees:[{id:'1'},{id:'1'}]};
  await assert.rejects(db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(duplicated),t1,userId]),(e:unknown)=>(e as {code?:string}).code==='PT422');
  await db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(saved),t1,userId]);
  const protectedRow=JSON.stringify((await db.query('select * from public.app_state')).rows);
  await assert.rejects(db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(initial),t2,userId]),(e:unknown)=>(e as {code?:string}).code==='PT412');
  const staleAudited=revised(initial,changed,t2,'stale-save');
  await assert.rejects(db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(staleAudited),t2,userId]),(e:unknown)=>(e as {code?:string}).code==='PT409');
  const lostAudit=revised(saved,{...saved,projects:initial.projects},t2,'attempted-revert');lostAudit.history[0].revisions=[];
  await assert.rejects(db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(lostAudit),t2,userId]),(e:unknown)=>(e as {code?:string}).code==='PT422');
  assert.equal(JSON.stringify((await db.query('select * from public.app_state')).rows),protectedRow);
 }finally{await db.close();}
});
test('guarded disjoint project writes and intentional audited restore keep every revision and actor',async()=>{
 const db=await legacyWorkspaceDatabase();try{
  const initial=workspaceFixture(),t0='2026-11-23T00:00:00.000Z',t1='2026-11-23T00:00:01.000Z',t2='2026-11-23T00:00:02.000Z',t3='2026-11-23T00:00:03.000Z';
  await db.query('insert into public.app_state(id,payload,updated_at,updated_by) values(1,$1,$2,$3)',[JSON.stringify(initial),t0,userId]);await db.exec(proposal());await db.exec(proposal());await workspaceOwner(db);
  const first=structuredClone(initial);first.projects[0].name='수정된 과제명';const saved=revised(initial,first,t1,'first');
  const write=(value:typeof saved,time:string,_base:string)=>{void _base;return db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(value),time,userId]);};
  await write(saved,t1,t0);const second=structuredClone(saved);second.projects[0].number='CHECK-02';const saved2=revised(saved,second,t2,'second');await write(saved2,t2,t1);
  const restore=revised(saved2,{...saved2,projects:initial.projects},t3,'intentional-restore');await write(restore,t3,t2);
  const value=(await db.query<{payload:typeof restore}>('select payload from public.app_state')).rows[0].payload;assert.equal(value.projects[0].name,initial.projects[0].name);assert.deepEqual(value.history.map(item=>item.id),['intentional-restore','second','first']);
 }finally{await db.close();}
});
