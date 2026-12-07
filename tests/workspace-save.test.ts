import test from 'node:test';
import assert from 'node:assert/strict';
import {applyPatches,diffData} from '../app/collaboration.ts';
import {boundedSave,SaveWaitError} from '../app/save-attempt.ts';
import {saveWorkspace,workspaceConflicts,type WorkspaceSnapshot} from '../app/workspace-save.ts';

const fixture=()=>({projects:[{id:'a',name:'가람 과제',budget:100},{id:'b',name:'누리 과제',budget:200}],employees:[],history:[] as {actor:string}[]});
type Data=ReturnType<typeof fixture>;
const snapshot=(data=fixture(),updatedAt='version-0'):WorkspaceSnapshot<Data>=>({data,updatedAt});
function harness(){
 let db=snapshot(),writes=0,reads=0;
 return {
  current:()=>structuredClone(db),counts:()=>({writes,reads}),
  async write(prepared:WorkspaceSnapshot<Data>,expected:string){writes++;if(expected!==db.updatedAt)return null;db=structuredClone(prepared);return db.updatedAt;},
  async refresh(){reads++;return structuredClone(db);},
 };
}
function save(db:ReturnType<typeof harness>,initial:WorkspaceSnapshot<Data>,draft:Data,actor:string,strictVersion=false){
 return boundedSave(attempt=>saveWorkspace({initial,patches:diffData(initial.data,draft),attempt,strictVersion,
  prepare:(latest,patches,version)=>({data:{...applyPatches(latest,patches),history:[{actor},...latest.history]},updatedAt:version+'-'+actor}),
  write:db.write,refresh:db.refresh,
 }));
}

test('normal save makes one conditional write and no preliminary read',async()=>{
 const db=harness(),initial=db.current(),draft=structuredClone(initial.data);draft.projects[0].budget=300;
 assert.equal((await save(db,initial,draft,'one')).kind,'saved');
 assert.deepEqual(db.counts(),{writes:1,reads:0});assert.equal(db.current().data.projects[0].budget,300);
});
test('two simultaneous saves on different projects preserve both edits and both actors',async()=>{
 const db=harness(),initial=db.current(),a=structuredClone(initial.data),b=structuredClone(initial.data);
 a.projects[0].budget=300;b.projects[1].budget=400;
 const results=await Promise.all([save(db,initial,a,'one'),save(db,initial,b,'two')]);
 assert.ok(results.every(result=>result.kind==='saved'));
 assert.deepEqual(db.current().data.projects.map(p=>p.budget),[300,400]);
 assert.deepEqual(db.current().data.history.map(entry=>entry.actor),['two','one']);
 assert.deepEqual(db.counts(),{writes:3,reads:1});
});
test('different fields of the same project merge, but competing values of one field stop',async()=>{
 for(const overlapping of [false,true]){
  const db=harness(),initial=db.current(),a=structuredClone(initial.data),b=structuredClone(initial.data);
  a.projects[0].budget=300;if(overlapping)b.projects[0].budget=400;else b.projects[0].name='새 과제명';
  await save(db,initial,a,'one');const result=await save(db,initial,b,'two');
  assert.equal(result.kind,overlapping?'conflict':'saved');
  assert.equal(db.current().data.projects[0].budget,300);
  assert.equal(db.current().data.projects[0].name,overlapping?'가람 과제':'새 과제명');
  if(result.kind==='conflict'){assert.equal(result.conflicts.length,1);assert.equal(result.snapshot.data.projects[0].budget,300);}
 }
});
test('a new field cannot resurrect a project deleted by another user',()=>{
 const base=fixture(),draft=structuredClone(base) as Data&{projects:(Data['projects'][number]&{memo?:string})[]};
 draft.projects[0].memo='작성 중';
 const remote={...base,projects:base.projects.slice(1)};
 assert.equal(workspaceConflicts(base,remote,diffData(base,draft)).length,1);
});
test('retry after an uncertain response recognizes edits already saved without duplicating history',async()=>{
 const db=harness(),initial=db.current(),draft=structuredClone(initial.data);draft.projects[0].budget=300;
 await save(db,initial,draft,'one');const result=await save(db,initial,draft,'retry');
 assert.equal(result.kind,'saved');assert.equal(db.current().data.history.length,1);
 assert.deepEqual(db.counts(),{writes:2,reads:1});
});
test('restore keeps its exact-version boundary instead of silently rebasing across another save',async()=>{
 const db=harness(),initial=db.current(),other=structuredClone(initial.data),restore=structuredClone(initial.data);
 other.projects[1].budget=400;restore.projects[0].budget=0;
 await save(db,initial,other,'one');
 assert.equal((await save(db,initial,restore,'restore',true)).kind,'strict-race');
 assert.deepEqual(db.current().data.projects.map(p=>p.budget),[100,400]);
});
test('continuous races stop at the bounded retry limit and an unchanged version is not blamed on another user',async()=>{
 for(const changed of [true,false]){
  const initial=snapshot(),draft=structuredClone(initial.data);draft.projects[0].budget=300;
  let writes=0,reads=0;
  const result=await boundedSave(attempt=>saveWorkspace({initial,patches:diffData(initial.data,draft),attempt,
   prepare:(data,patches,updatedAt)=>({data:applyPatches(data,patches),updatedAt:updatedAt+'-next'}),
   write:async()=>{writes++;return null;},
   refresh:async()=>{reads++;return {...initial,updatedAt:changed?'remote-'+reads:initial.updatedAt};},
  }));
  assert.equal(result.kind,changed?'busy':'unconfirmed');assert.equal(writes,changed?4:1);assert.equal(reads,changed?3:1);
 }
});
test('a stalled refresh expires and its late response cannot cause an additional write',async()=>{
 const initial=snapshot(),draft=structuredClone(initial.data);draft.projects[0].budget=300;
 let release!:(value:WorkspaceSnapshot<Data>)=>void,writes=0;
 const pending=new Promise<WorkspaceSnapshot<Data>>(resolve=>{release=resolve});
 await assert.rejects(boundedSave(attempt=>saveWorkspace({initial,patches:diffData(initial.data,draft),attempt,
  prepare:(data,patches,updatedAt)=>({data:applyPatches(data,patches),updatedAt:updatedAt+'-next'}),
  write:async()=>{writes++;return null;},refresh:()=>pending,
 }),{timeoutMs:15}),SaveWaitError);
 release({...initial,updatedAt:'late'});await new Promise(setImmediate);assert.equal(writes,1);
});
