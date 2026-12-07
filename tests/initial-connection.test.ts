import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { withLegacyInsuranceExemptions } from '../app/hr/legacy-exemptions.ts';
import { connectionFailure,connectionTimeoutMessage,INITIAL_CONNECTION_TIMEOUT_MS,watchInitialConnection } from '../app/initial-connection.ts';
import type { FixtureAwaitable,FixtureContext,FixtureQuery } from './fixtures/query-types.ts';
import { workspaceSource } from './fixtures/workspace-source.ts';
const source=workspaceSource();
const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let effect:ts.Node|undefined;
function visit(node:ts.Node){if(ts.isCallExpression(node)&&node.expression.getText(ast)==='useEffect'&&node.arguments[0]?.getText(ast).includes('const initializeAuth ='))effect=node.arguments[0];ts.forEachChild(node,visit);}visit(ast);assert.ok(effect);
const loader=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='loadStoredData');assert.ok(loader);
const executable=ts.transpileModule(loader.getText(ast)+';const effect='+effect.getText(ast)+'; effect();',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};}
const session={user:{id:'fixture-user',email:'example@test.invalid',user_metadata:{}}};
const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();};
function mount(stage:'session'|'permission'|'data'|'ready'|'permission-error'|'data-error'|'compatibility'|'compatibility-error'){
 const pending=deferred<unknown>(),state:Record<string,unknown>={},calls:string[]=[];let aborted=false,listener:((event:string,next:unknown)=>void)|undefined;
 const context:FixtureContext={watchInitialConnection,connectionFailure,connectionTimeoutMessage,URLSearchParams,initialData:{},normalize:(v:unknown)=>v,syncNotifications:(v:unknown)=>v,withLegacyInsuranceExemptions,needsEmploymentDepartureMigration:()=>false,needsParticipationRangeMigration:()=>false,oauthHashSession:()=>null,sessionStorage:{getItem:()=>null,removeItem:()=>assert.fail('No navigation preference should be removed')},window:{location:{hash:'',pathname:'/',search:'',replace:()=>assert.fail('No redirect expected')},setTimeout},supabase:{rpc:()=>{const chain:FixtureAwaitable<unknown>={abortSignal:(signal:AbortSignal)=>{signal.addEventListener('abort',()=>{aborted=true;},{once:true});return chain;},then:(yes,no)=>(stage==='compatibility'?pending.promise:Promise.resolve(stage==='compatibility-error'?{data:null,error:{message:'EXAMPLE_PRIVATE_PAYLOAD_DO_NOT_DISPLAY'}}:{data:{},error:null})).then(yes,no)};return chain;},auth:{getSession:()=>stage==='session'?pending.promise:Promise.resolve({data:{session},error:null}),onAuthStateChange:(cb:NonNullable<typeof listener>)=>{listener=cb;return {data:{subscription:{unsubscribe(){listener=undefined;}}}};}},from:(table:string)=>{
  calls.push(table);const value=table==='authorized_users'?{data:{display_name:'Example',role:'editor',active:true},error:null}:{data:{payload:{employees:[],projects:[]},updated_at:'2026-01-01'},error:null};
  const wait=(stage==='permission'&&table==='authorized_users')||(stage==='data'&&table==='app_state');
  const failed=(stage==='permission-error'&&table==='authorized_users')||(stage==='data-error'&&table==='app_state');
  const chain:FixtureQuery<unknown>={select:()=>chain,eq:()=>chain,maybeSingle:()=>chain,abortSignal:(signal:AbortSignal)=>{signal.addEventListener('abort',()=>{aborted=true;},{once:true});return chain;},then:(yes,no)=>(wait?pending.promise:Promise.resolve(failed?{data:null,error:{code:'PGRST003',message:'EXAMPLE_PRIVATE_PAYLOAD_DO_NOT_DISPLAY'}}:value)).then(yes,no)};return chain;
 }}};
 for(const name of new Set([...effect!.getText(ast).matchAll(/\b(set[A-Z]\w*|rawSetData)\(/g)].map(m=>m[1])))context[name]=(value:unknown)=>{state[name]=value;};
 const cleanup=new vm.Script(executable).runInNewContext(context) as ()=>void;
 return {state,calls,pending,cleanup,aborted:()=>aborted,listener:()=>listener};
}
for(const stage of ['session','permission','data'] as const)test(`HR initial ${stage} never resolves: stop loading, block saves and ignore late results`,async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const app=mount(stage);await flush();
 t.mock.timers.tick(INITIAL_CONNECTION_TIMEOUT_MS);await flush();
 assert.equal(app.state.setAuthReady,true);assert.equal(app.state.setViewer,null);assert.equal(app.state.setDbLoaded,false);assert.equal(app.state.setConnectionRetryRequired,true);assert.equal(app.state.setAuthError,connectionTimeoutMessage(stage));
 const before=JSON.stringify(app.state);app.pending.resolve(stage==='session'?{data:{session},error:null}:stage==='permission'?{data:{role:'editor'},error:null}:{data:{payload:{employees:[],projects:[]},updated_at:'2026-01-01'},error:null});await flush();
 assert.equal(JSON.stringify(app.state),before);assert.equal(app.listener(),undefined);if(stage!=='session')assert.equal(app.aborted(),true);app.cleanup();
});
test('successful HR connection stays ready beyond the deadline and keeps its auth listener',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const app=mount('ready');await flush();assert.equal(app.state.setDbLoaded,true);assert.equal(app.state.setAuthReady,true);assert.equal(typeof app.listener(),'function');
 const before=JSON.stringify(app.state);t.mock.timers.tick(INITIAL_CONNECTION_TIMEOUT_MS*2);await flush();assert.equal(JSON.stringify(app.state),before);assert.equal(app.state.setConnectionRetryRequired,false);app.cleanup();
});
test('same-user focus sign-in and token refresh never reload or replace an edited workspace',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const app=mount('ready');await flush();
 const reads=app.calls.length;app.state.rawSetData={privateDraft:'example edit'};
 for(const event of ['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED']){app.listener()?.(event,session);t.mock.timers.tick(1);await flush();}
 assert.equal(app.calls.length,reads);assert.deepEqual(app.state.rawSetData,{privateDraft:'example edit'});app.cleanup();
});
test('a stalled eligibility-compatibility read uses the existing data deadline and ignores its late response',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const app=mount('compatibility');await flush();assert.equal(app.state.setDbLoaded,undefined);
 t.mock.timers.tick(INITIAL_CONNECTION_TIMEOUT_MS);await flush();assert.equal(app.state.setAuthReady,true);assert.equal(app.state.setDbLoaded,false);assert.equal(app.state.setAuthError,connectionTimeoutMessage('data'));assert.equal(app.aborted(),true);
 const before=JSON.stringify(app.state);app.pending.resolve({data:{},error:null});await flush();assert.equal(JSON.stringify(app.state),before);app.cleanup();
});
test('a failed compatibility read blocks writes without displaying its private error',async()=>{
 const app=mount('compatibility-error');await flush();assert.equal(app.state.setDbLoaded,false);assert.equal(app.state.setConnectionRetryRequired,true);assert.equal(app.state.rawSetData,undefined);assert.doesNotMatch(JSON.stringify(app.state),/EXAMPLE_PRIVATE/);app.cleanup();
});
test('unmount before session resolution causes no timeout or late state updates',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const app=mount('session');app.cleanup();t.mock.timers.tick(INITIAL_CONNECTION_TIMEOUT_MS);app.pending.resolve({data:{session},error:null});await flush();assert.deepEqual(app.state,{});assert.deepEqual(app.calls,[]);
});
test('connection retry only reloads; timeout code never removes sessions or operating storage',()=>{
 assert.match(readFileSync(new URL('../app/workspace/WorkspaceView.tsx',import.meta.url),'utf8'),/connectionRetryRequired\s*\?\s*\(?\s*<button[\s\S]{0,600}window\.location\.reload\(\)/);
 assert.doesNotMatch(readFileSync(new URL('../app/initial-connection.ts',import.meta.url),'utf8'),/localStorage|sessionStorage|signOut|removeItem|clear\(/);
});
for(const stage of ['permission-error','data-error'] as const)test(`HR ${stage} keeps the workspace closed and offers a connection retry without reflecting private error text`,async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const app=mount(stage);await flush();assert.equal(app.state.setAuthReady,true);assert.equal(app.state.setViewer,null);assert.equal(app.state.setConnectionRetryRequired,true);assert.doesNotMatch(JSON.stringify(app.state),/EXAMPLE_PRIVATE_PAYLOAD/);assert.equal(app.state.rawSetData,undefined);app.cleanup();
});
test('connection failure classification exposes only fixed public codes and descriptions',()=>{
 const privateText='EXAMPLE_PRIVATE_PAYLOAD_DO_NOT_DISPLAY';
 for(const code of ['PGRST000','PGRST001','PGRST002','PGRST003']){const result=connectionFailure('permission',{code,message:privateText,details:privateText,hint:privateText});assert.equal(result.retryConnection,true);assert.equal(result.code,code);assert.doesNotMatch(JSON.stringify(result),/EXAMPLE_PRIVATE/);}
 for(const code of ['42501','401','PGRST301','PGRST303'])assert.equal(connectionFailure('permission',{code,message:privateText}).retryConnection,false);
 assert.equal(connectionFailure('session',{status:504,message:privateText}).retryConnection,true);
 assert.equal(connectionFailure('session',{name:'TimeoutError',message:privateText}).retryConnection,true);
 assert.equal(connectionFailure('session',{code:privateText,message:privateText}).code,'CONNECTION_ERROR');
});
