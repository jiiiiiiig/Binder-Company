import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {legacyWorkspaceDatabase,workspaceFixture,workspaceOwner} from './workspace-write-boundary.test.ts';
import {collectProjectInfoRevisions} from '../app/project-info-history.ts';
const actor='20261123-0000-4000-8000-000000000001',t0='2026-11-25T00:00:00.000Z',t1='2026-11-25T00:00:01.000Z';
const original=readFileSync('supabase/migrations/20261123_workspace_save_boundary.sql','utf8'),repair=readFileSync('supabase/migrations/20261125_workspace_guard_performance.sql','utf8');
test('optimized guard retains all identity, ordered history and before/after project checks',async()=>{
 for(const optimized of [false,true]){const db=await legacyWorkspaceDatabase();try{
  const initial=workspaceFixture();initial.history=Array.from({length:500},(_,i)=>({id:'retained-'+i,detail:'검토용 이력'}));
  initial.projects[0].phases[0].laborChecks={'2026-09':{cash:false}} as any;
  await db.query('insert into public.app_state(id,payload,updated_at,updated_by) values(1,$1,$2,$3)',[JSON.stringify(initial),t0,actor]);await db.exec(original);if(optimized){await db.exec(repair);await db.exec(repair);}await workspaceOwner(db);
  const next=structuredClone(initial);next.projects[0].name='검토 변경 과제명';next.projects[0].number='CHECK-02';next.projects[0].phases[0].laborChecks={'2026-09':{cash:true}} as any;
  next.history=[{id:'current-save',actorId:actor,updatedAt:t1,revisions:collectProjectInfoRevisions(initial.projects,next.projects)},...initial.history].slice(0,500);
  const write=(value:typeof next,time=t1)=>db.query('update public.app_state set payload=$1,updated_at=$2,updated_by=$3 where id=1',[JSON.stringify(value),time,actor]);
  for(const [mutate,code] of [
   [(p:any)=>{p.history=[];},'PT412'],[(p:any)=>{p.history[1].detail='바뀐 과거';},'PT409'],
   [(p:any)=>{p.history[0].actorId='20261123-0000-4000-8000-000000000002';},'PT422'],
   [(p:any)=>{p.history[0].updatedAt=t0;},'PT422'],[(p:any)=>{p.history[0].revisions=[];},'PT422'],
   [(p:any)=>{p.projects.push(p.projects[0]);},'PT422'],[(p:any)=>{p.history[0].id=p.history[1].id;},'PT422'],
  ] as const){const tampered=structuredClone(next);mutate(tampered);await assert.rejects(write(tampered),(error:any)=>error.code===code);}
  await write(next);const saved=(await db.query<{payload:typeof next}>('select payload from public.app_state where id=1')).rows[0].payload;
  assert.deepEqual(saved,JSON.parse(JSON.stringify(next)));assert.equal((saved.projects[0].phases[0].laborChecks as any)['2026-09'].cash,true);assert.equal(saved.history.length,500);
  await assert.rejects(write(next,t0),(error:any)=>error.code==='PT409');
  const permissions=(await db.query<{allowed:boolean}>("select has_function_privilege('authenticated','public.binder_guard_workspace_write_v1()','execute') as allowed")).rows[0];assert.equal(permissions.allowed,false);
 }finally{await db.close();}}
});
