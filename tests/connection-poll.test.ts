import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { POLL_READ_TIMEOUT_MS,startConnectionPoll } from '../app/connection-poll.ts';
import { withLegacyInsuranceExemptions } from '../app/hr/legacy-exemptions.ts';
import type { FixtureAwaitable,FixtureContext,FixtureSelection } from './fixtures/query-types.ts';
import { workspaceSource } from './fixtures/workspace-source.ts';
const source=workspaceSource(),ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let effect:ts.Node|undefined;function visit(n:ts.Node){if(ts.isCallExpression(n)&&n.expression.getText(ast)==='useEffect'&&n.arguments[0]?.getText(ast).match(/const stop\s*=\s*startConnectionPoll/))effect=n.arguments[0];ts.forEachChild(n,visit);}visit(ast);assert.ok(effect);
const loader=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='loadStoredData');assert.ok(loader);
const executable=ts.transpileModule(loader.getText(ast)+';const effect='+effect.getText(ast)+';effect();',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();};
function mount(dirty=false){
 let visible=true;const requests:{signal?:AbortSignal;columns?:string;resolve:(v:unknown)=>void;promise:Promise<unknown>}[]=[],state:Record<string,unknown>={};
 const workspaceChanges={current:0},saveInFlight={current:false};
 const context:FixtureContext={viewer:{userId:'fixture-editor',role:'editor'},dbLoaded:true,baseUpdatedAt:'2026-01-01',dirty,workspaceChanges,renderedWorkspaceChanges:0,saveInFlight,normalize:(v:unknown)=>v,syncNotifications:(v:unknown)=>v,withLegacyInsuranceExemptions,startConnectionPoll:(read:Parameters<typeof startConnectionPoll>[0])=>startConnectionPoll(read,{visible:()=>visible}),supabase:{rpc:()=>{const chain:FixtureAwaitable<unknown>={abortSignal:()=>chain,then:(yes,no)=>Promise.resolve({data:{},error:null}).then(yes,no)};return chain;},from:()=>{
  let resolve!:(v:unknown)=>void;const request={promise:new Promise(r=>resolve=r),resolve:(v:unknown)=>resolve(v),signal:undefined as AbortSignal|undefined,columns:undefined as string|undefined};requests.push(request);
  const chain:FixtureSelection<unknown>={select:(columns:string)=>{request.columns=columns;return chain;},eq:()=>chain,abortSignal:(s:AbortSignal)=>{request.signal=s;return chain;},maybeSingle:()=>request.promise};return chain;
 }}};
 for(const name of ['setRemoteNotice','rawSetData','setBaseData','setBaseUpdatedAt','setSaved'])context[name]=(v:unknown)=>{state[name]=v;};
 const cleanup=new vm.Script(executable).runInNewContext(context) as ()=>void;
 return {requests,state,cleanup,workspaceChanges,saveInFlight,hide:()=>{visible=false;},show:()=>{visible=true;}};
}
const changed={data:{payload:{employees:[],projects:[]},updated_at:'2026-01-02'}};
test('stalled HR background read is single-flight, aborts, and ignores a late result',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});const app=mount();t.mock.timers.tick(10000);await flush();assert.equal(app.requests.length,1);
 t.mock.timers.tick(POLL_READ_TIMEOUT_MS+60000);await flush();assert.equal(app.requests.length,1);assert.equal(app.requests[0].signal?.aborted,true);
 app.requests[0].resolve(changed);await flush();assert.deepEqual(app.state,{});app.cleanup();
});
test('hidden HR tabs do not poll and visible tabs resume without parallel reads',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});const app=mount();app.hide();t.mock.timers.tick(60000);await flush();assert.equal(app.requests.length,0);app.show();t.mock.timers.tick(10000);await flush();assert.equal(app.requests.length,1);assert.equal(app.requests[0].columns,'updated_at');app.requests[0].resolve({data:{updated_at:changed.data.updated_at}});await flush();assert.equal(app.requests.length,2);assert.equal(app.requests[1].columns,'payload, updated_at');app.requests[1].resolve(changed);await flush();assert.deepEqual(app.state.rawSetData,changed.data.payload);app.cleanup();
});

test('an unchanged HR revision never downloads the workspace or its history',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});const app=mount();t.mock.timers.tick(10000);await flush();
 assert.equal(app.requests[0].columns,'updated_at');app.requests[0].resolve({data:{updated_at:'2026-01-01'}});await flush();
 assert.equal(app.requests.length,1);assert.deepEqual(app.state,{});app.cleanup();
});
test('HR poll preserves unsaved work and only signals a remote revision',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});const app=mount(true);t.mock.timers.tick(10000);await flush();app.requests[0].resolve(changed);await flush();assert.equal(app.state.setRemoteNotice,'2026-01-02');assert.equal(app.state.rawSetData,undefined);app.cleanup();
});
test('disposed HR polls abort and cannot apply data after navigation',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});const app=mount();t.mock.timers.tick(10000);await flush();app.cleanup();assert.equal(app.requests[0].signal?.aborted,true);app.requests[0].resolve(changed);await flush();t.mock.timers.tick(60000);assert.deepEqual(app.state,{});assert.equal(app.requests.length,1);
});
test('a poll that started before a local edit or save cannot replace the workspace',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 const editing=mount(),saving=mount();
 t.mock.timers.tick(10000);await flush();
 editing.workspaceChanges.current++;
 saving.saveInFlight.current=true;
 for(const app of [editing,saving]){
  app.requests[0].resolve(changed);await flush();
  assert.equal(app.state.rawSetData,undefined);
  app.cleanup();
 }
});
