import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { HrReadError } from '../app/hr/read-error.ts';
import { newestVersions } from '../app/hr/versions.ts';
import type { FixtureContext } from './fixtures/query-types.ts';
const source=readFileSync('app/hr/useInsurance.ts','utf8'),ast=ts.createSourceFile('useInsurance.ts',source,ts.ScriptTarget.Latest,true);
let effect:ts.ArrowFunction|undefined;function visit(node:ts.Node){if(ts.isCallExpression(node)&&node.expression.getText(ast)==='useEffect')effect=node.arguments[0] as ts.ArrowFunction;ts.forEachChild(node,visit);}visit(ast);assert.ok(effect);
const script=ts.transpileModule('run.effect='+effect.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const notice={id:'notice',month:'2026-11',type:'health',version:1,entries:[]};
function harness(){
 type State={notices:(typeof notice)[];profiles:unknown[];names:unknown[];pending:boolean;error:string;queuedRefreshes?:number};
 const state:State={notices:[],profiles:[],names:[],pending:true,error:''},writes={current:0},run:{effect?:()=>()=>void}={};let read!:(signal:AbortSignal)=>Promise<void>;
 const incoming:{notices:(typeof notice)[]|Promise<(typeof notice)[]>;profiles:unknown[];names:unknown[];failure?:Error;profileFailure?:Error;nameFailure?:Error}={notices:[notice],profiles:[],names:[]};
 const assign=<Key extends keyof State>(field:Key)=>(value:State[Key]|((old:State[Key])=>State[Key]))=>{state[field]=typeof value==='function'?(value as (old:State[Key])=>State[Key])(state[field]):value;};
 const context:FixtureContext={run,userId:'qa-owner',role:'admin',viewer:{userId:'qa-owner',role:'admin'},canManageHr:()=>true,originals:{clear(){}},employeeRef:{current:[]},localWrites:writes,
  rawNotices:assign('notices'),rawProfiles:assign('profiles'),setNameLinks:assign('names'),setError:assign('error'),setRefreshPending:assign('pending'),setRevision:()=>{},
  loadInsurance:async()=>{if(incoming.failure)throw incoming.failure;return incoming.notices;},loadProfiles:async()=>{if(incoming.profileFailure)throw incoming.profileFailure;return incoming.profiles;},loadInsuranceNameLinks:async()=>{if(incoming.nameFailure)throw incoming.nameFailure;return incoming.names;},
  startForegroundRefresh:(fn:(signal:AbortSignal)=>Promise<void>)=>{read=fn;return {refresh:()=>{state.queuedRefreshes=(state.queuedRefreshes??0)+1;},stop:()=>{}};},newestVersions,HrReadError,environment:{target:'production'},process:{env:{}},readEvidenceOriginal:()=>{},restoreDemoEvidence:async()=>0,addEventListener:()=>{},removeEventListener:()=>{}};
 new vm.Script(script).runInNewContext(context);const cleanup=run.effect!();return {state,writes,incoming,read:(signal=new AbortController().signal)=>read(signal),cleanup};
}
test('transient profile/name reads and timeouts preserve committed insurance; confirmed access denial clears it',async()=>{
 const h=harness();await h.read();assert.equal(h.state.notices.length,1);assert.equal(h.state.pending,false);
 h.incoming.profileFailure=Error('private body must not escape');await h.read();assert.equal(h.state.notices.length,1);assert.equal(h.state.pending,true);assert.ok(!h.state.error.includes('private'));
 h.incoming.nameFailure=new HrReadError('withheld','42501');await h.read();assert.equal(h.state.notices.length,0);assert.equal(h.state.names.length,0);
 delete h.incoming.profileFailure;delete h.incoming.nameFailure;await h.read();assert.equal(h.state.notices.length,1);
 h.incoming.failure=Error('request aborted');const controller=new AbortController();controller.abort();await h.read(controller.signal);assert.equal(h.state.notices.length,1);assert.equal(h.state.pending,true);h.cleanup();
});
test('a refresh begun before a successful upload cannot erase that upload with an empty or stale result',async()=>{
 const h=harness();let resolve!:(value:(typeof notice)[])=>void;h.incoming.notices=new Promise(r=>{resolve=r;});
 const pending=h.read();h.state.notices=[{...notice,version:2}];h.writes.current++;resolve([]);await pending;
 assert.equal(h.state.notices.length,1);assert.equal(h.state.notices[0].version,2);
 assert.equal(h.state.queuedRefreshes,1);assert.equal(h.state.pending,true);
 h.incoming.notices=[notice];await h.read();assert.equal(h.state.notices[0].version,2);h.cleanup();
});
