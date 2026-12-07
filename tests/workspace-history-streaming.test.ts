import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { collectProjectInfoRevisions } from '../app/project-info-history.ts';
import { legacyWorkspaceDatabase,workspaceFixture,workspaceOwner } from './workspace-write-boundary.test.ts';

const actor='20261123-0000-4000-8000-000000000001';
const t0='2026-12-03T00:00:00.000Z',t1='2026-12-03T00:00:01.000Z';
const boundary=readFileSync('supabase/migrations/20261123_workspace_save_boundary.sql','utf8');
const previous=readFileSync('supabase/migrations/20261125_workspace_guard_performance.sql','utf8');
const repair=readFileSync('supabase/migrations/20261203_workspace_history_streaming.sql','utf8');

test('streamed history validates every retained value and order at the retention boundaries',async()=>{
 const db=await legacyWorkspaceDatabase();
 try{
  await db.exec(boundary);await db.exec(previous);await db.exec(repair);await db.exec(repair);
  for(const count of [0,1,498,499,500,501]){
   await db.exec('reset role');
   const before=workspaceFixture();
   before.history=Array.from({length:count},(_,i)=>({id:'old-'+i,revisions:[],detail:'보관 내용 '+i,nested:{value:i}}));
   await db.query('insert into public.app_state(id,payload,updated_at,updated_by) values(1,$1,$2,$3) on conflict(id) do update set payload=excluded.payload,updated_at=excluded.updated_at,updated_by=excluded.updated_by',[JSON.stringify(before),t0,actor]);
   const after=structuredClone(before);after.projects[0].name='저장한 과제';
   after.history=[{id:'fresh',actorId:actor,updatedAt:t1,revisions:collectProjectInfoRevisions(before.projects,after.projects)},...before.history].slice(0,500);
   await workspaceOwner(db);
   const write=(payload:typeof after)=>db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1 and updated_at=$4',[JSON.stringify(payload),t1,actor,t0]);
   if(count){
    const changed=structuredClone(after);changed.history.at(-1)!.nested={value:-1};
    await assert.rejects(write(changed),(e:unknown)=>(e as {code?:string}).code==='PT409');
    const reused=structuredClone(after);reused.history[0].id=before.history.at(-1)!.id;
    await assert.rejects(write(reused),(e:unknown)=>(e as {code?:string}).code==='PT422');
   }
   if(count>1){
    const swapped=structuredClone(after);[swapped.history[1],swapped.history[2]]=[swapped.history[2],swapped.history[1]];
    await assert.rejects(write(swapped),(e:unknown)=>(e as {code?:string}).code==='PT409');
   }
   const unaudited=structuredClone(after);unaudited.history[0].revisions=[];
   await assert.rejects(write(unaudited),(e:unknown)=>(e as {code?:string}).code==='PT422');
   const changedActor=structuredClone(after);changedActor.history[0].actorId='20261123-0000-4000-8000-000000000002';
   await assert.rejects(write(changedActor),(e:unknown)=>(e as {code?:string}).code==='PT422');
   await write(after);
   const saved=(await db.query<{payload:typeof after}>('select payload from public.app_state where id=1')).rows[0].payload;
   assert.deepEqual(saved,JSON.parse(JSON.stringify(after)));
   assert.equal(saved.history.length,Math.min(count+1,500));
   const denied=(await db.query<{allowed:boolean}>("select has_function_privilege('authenticated','public.binder_guard_workspace_write_v1()','execute') as allowed")).rows[0];
   assert.equal(denied.allowed,false);
  }
 }finally{await db.close();}
});

test('streamed guard migration preserves stored contents and refuses an unknown guard',async()=>{
 const db=await legacyWorkspaceDatabase();
 try{
  const initial=workspaceFixture();
  await db.query('insert into public.app_state(id,payload,updated_at,updated_by) values(1,$1,$2,$3)',[JSON.stringify(initial),t0,actor]);
  await db.exec(boundary);await db.exec(previous);
  const snapshot=JSON.stringify((await db.query('select * from public.app_state')).rows);
  await db.exec(repair);assert.equal(JSON.stringify((await db.query('select * from public.app_state')).rows),snapshot);
  const definition=(await db.query<{body:string}>("select pg_get_functiondef('public.binder_guard_workspace_write_v1()'::regprocedure) as body")).rows[0].body;
  await db.exec(definition.replace('Workspace write identity rejected','Unknown guard'));
  await assert.rejects(db.exec(repair));await db.exec('rollback');
  assert.equal(JSON.stringify((await db.query('select * from public.app_state')).rows),snapshot);
 }finally{await db.close();}
});
