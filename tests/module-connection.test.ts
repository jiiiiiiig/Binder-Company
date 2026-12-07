import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { connectionFailure,connectionTimeoutMessage,INITIAL_CONNECTION_TIMEOUT_MS,watchInitialConnection } from '../app/initial-connection.ts';
import type { FixtureContext,FixtureSelection } from './fixtures/query-types.ts';
const session={user:{id:'fixture-user',email:'example@test.invalid',user_metadata:{}}};
const flush=async()=>{for(let i=0;i<18;i++)await Promise.resolve();};
function mount(module:'finance'|'settings',stage:'session'|'permission'|'membership'|'permission-error'|'ready'){
 const source=readFileSync(new URL(`../app/${module}/page.tsx`,import.meta.url),'utf8'),ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let effect:ts.Node|undefined;
 function visit(n:ts.Node){if(ts.isCallExpression(n)&&n.expression.getText(ast)==='useEffect'&&n.arguments[0]?.getText(ast).includes('supabase.auth.getSession'))effect=n.arguments[0];ts.forEachChild(n,visit);}visit(ast);assert.ok(effect);
 let resolve!:(v:unknown)=>void;const pending=new Promise(r=>resolve=r),state:Record<string,unknown>={},calls:string[]=[];let signal:AbortSignal|undefined,listener:((event:string,s:unknown)=>void)|undefined;
 const context:FixtureContext={watchInitialConnection,connectionFailure,connectionTimeoutMessage,URLSearchParams,identity:{current:null},generation:{current:0},authGeneration:{current:0},location:{hash:'',pathname:'/',search:''},history:{replaceState:()=>assert.fail('No callback expected')},oauthHashSession:()=>null,setTimeout,getFinanceAccess:(s:AbortSignal)=>{
  signal=s;calls.push('role');if(stage==='permission')return pending;
  if(stage==='permission-error')return Promise.reject({code:'PGRST003',message:'EXAMPLE_PRIVATE_PAYLOAD_DO_NOT_DISPLAY'});return Promise.resolve('owner');
 },supabase:{auth:{getSession:()=>stage==='session'?pending:Promise.resolve({data:{session},error:null}),onAuthStateChange:(cb:NonNullable<typeof listener>)=>{listener=cb;return {data:{subscription:{unsubscribe(){listener=undefined;}}}};}},from:()=>{
  calls.push('membership');const chain:FixtureSelection<unknown>={select:()=>chain,eq:()=>chain,abortSignal:()=>chain,maybeSingle:()=>stage==='membership'?pending:Promise.resolve({data:{active:true},error:null})};return chain;
 }}};
 for(const name of new Set([...effect.getText(ast).matchAll(/\b(set[A-Z]\w*)\(/g)].map(m=>m[1])))context[name]=(v:unknown)=>{state[name]=v;};
 const executable=ts.transpileModule('const effect='+effect.getText(ast)+';effect();',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const cleanup=new vm.Script(executable).runInNewContext(context) as ()=>void;
 return {state,calls,cleanup,resolve,signal:()=>signal,listener:()=>listener};
}
for(const fixtureModule of ['finance','settings'] as const){
 for(const stage of ['session','permission'] as const)test(`${fixtureModule} ${stage} stalls end with a safe retry and reject late identities`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const app=mount(fixtureModule,stage);await flush();t.mock.timers.tick(INITIAL_CONNECTION_TIMEOUT_MS);await flush();assert.equal(app.state.setReady,true);assert.equal(app.state.setViewer,null);assert.equal(app.state.setConnectionRetryRequired,true);assert.equal(app.state.setError,connectionTimeoutMessage(stage));
  const before=JSON.stringify(app.state);app.resolve(stage==='session'?{data:{session},error:null}:'owner');await flush();assert.equal(JSON.stringify(app.state),before);assert.equal(app.listener(),undefined);if(stage==='permission')assert.equal(app.signal()?.aborted,true);app.cleanup();
 });
 test(`${fixtureModule} transient API failure retries the connection without exposing database messages`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const app=mount(fixtureModule,'permission-error');await flush();assert.equal(app.state.setReady,true);assert.equal(app.state.setConnectionRetryRequired,true);assert.doesNotMatch(JSON.stringify(app.state),/EXAMPLE_PRIVATE/);app.cleanup();
 });
 test(`${fixtureModule} successful startup cancels its timer and token renewal keeps the editor`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const app=mount(fixtureModule,'ready');await flush();assert.equal(app.state.setReady,true);assert.ok(app.state.setViewer);const viewer=app.state.setViewer;assert.equal(typeof app.listener(),'function');
  t.mock.timers.tick(INITIAL_CONNECTION_TIMEOUT_MS*2);await flush();assert.equal(app.state.setViewer,viewer);assert.equal(app.state.setConnectionRetryRequired,false);app.listener()!('TOKEN_REFRESHED',session);t.mock.timers.tick(0);await flush();assert.equal((app.state.setViewer as {userId?:string;id?:string}).userId??(app.state.setViewer as {id?:string}).id,'fixture-user');assert.equal(app.state.setConnectionRetryRequired,false);app.cleanup();
 });
 test(`${fixtureModule} unmount during initialization makes no late updates`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const app=mount(fixtureModule,'session');app.cleanup();t.mock.timers.tick(INITIAL_CONNECTION_TIMEOUT_MS);app.resolve({data:{session},error:null});await flush();assert.deepEqual(app.state,{});assert.deepEqual(app.calls,[]);
 });
}
test('finance membership lookup cannot leave initial connection pending forever',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const app=mount('finance','membership');await flush();t.mock.timers.tick(INITIAL_CONNECTION_TIMEOUT_MS);await flush();assert.equal(app.state.setReady,true);assert.equal(app.state.setConnectionRetryRequired,true);const before=JSON.stringify(app.state);app.resolve({data:{active:true},error:null});await flush();assert.equal(JSON.stringify(app.state),before);app.cleanup();
});
