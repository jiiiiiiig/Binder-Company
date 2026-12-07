import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { startForegroundRefresh } from '../app/foreground-refresh.ts';
import { refreshVersionedRows } from '../app/hr/incremental-rows.ts';
import type { FixtureContext } from './fixtures/query-types.ts';
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
type Row={id:string;version:number;entries:string[]};
const rows=():Row[]=>Array.from({length:48},(_,i)=>({id:'notice-'+i,version:1,entries:Array.from({length:60},(_,j)=>'Example record '+j+' '.repeat(80))}));
const key=(row:Row)=>row.id,version=(row:Row)=>row.version;

test('unchanged insurance catalogs avoid repeated private payloads and use tab-owned memory',async()=>{
 const previous=rows(),versions=previous.map(({id,version})=>({id,version}));let calls=0;
 const next=await refreshVersionedRows({previous,versions,key,version,fetchRows:async()=>{calls++;throw Error();}});
 assert.equal(calls,0);assert.equal(next[0],previous[0]);
 const fullBytes=Buffer.byteLength(JSON.stringify(previous)),versionBytes=Buffer.byteLength(JSON.stringify(versions));
 assert.ok(versionBytes<fullBytes/100);
});
test('only changed/new rows are fetched; removed catalog entries do not survive the result',async()=>{
 const previous=rows(),updated={...previous[1],version:2},added={id:'new',version:1,entries:['Example']};
 const versions=[{id:updated.id,version:2},{id:added.id,version:1},...previous.slice(2).map(({id,version})=>({id,version}))];
 let requested:string[]=[];
 const next=await refreshVersionedRows({previous,versions,key,version,fetchRows:async ids=>{requested=ids;return [updated,added];}});
 assert.deepEqual(requested,[updated.id,added.id]);assert.equal(next.length,48);assert.ok(!next.some(row=>row.id===previous[0].id));assert.equal(next[0].version,2);
 assert.deepEqual(await refreshVersionedRows({previous,versions:[],key,version,fetchRows:async()=>{throw Error();}}),[]);
});
test('partial, duplicate, unrequested and stale changed-row responses fail closed',async()=>{
 const previous=rows(),versions=[{id:previous[0].id,version:2}];
 for(const incoming of [[],[previous[0]],[{...previous[0],version:2},{...previous[0],version:2}],[{id:'other',version:2,entries:[]}]])await assert.rejects(refreshVersionedRows({previous,versions,key,version,fetchRows:async()=>incoming}));
 await assert.rejects(refreshVersionedRows({previous,versions:[versions[0],versions[0]],key,version,fetchRows:async()=>[]}));
});
test('newer in-memory saves are not rolled back by an older catalog and cancelled refreshes do not fetch',async()=>{
 const previous=[{id:'one',version:3,entries:['Newer example']}];let calls=0;
 const next=await refreshVersionedRows({previous,versions:[{id:'one',version:2}],key,version,fetchRows:async()=>{calls++;return [];}});
 assert.equal(next[0].version,3);assert.equal(calls,0);
 const controller=new AbortController();controller.abort();await assert.rejects(refreshVersionedRows({previous,versions:[],key,version,signal:controller.signal,fetchRows:async()=>{calls++;return [];}}));assert.equal(calls,0);
});
test('hidden windows make no data polls, returning to view refreshes, and rapid focus events coalesce',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval','Date']});
 let visible=false,calls=0;const events=new EventTarget();
 const poll=startForegroundRefresh(async()=>{calls++;},{visible:()=>visible,events});await flush();
 t.mock.timers.tick(600000);await flush();assert.equal(calls,0);
 visible=true;events.dispatchEvent(new Event('visibilitychange'));await flush();assert.equal(calls,1);
 for(let i=0;i<10;i++)events.dispatchEvent(new Event('focus'));await flush();assert.equal(calls,1);
 t.mock.timers.tick(60000);await flush();assert.equal(calls,2);poll.stop();
 events.dispatchEvent(new Event('focus'));t.mock.timers.tick(60000);await flush();assert.equal(calls,2);
});
test('explicit HR saves get one refresh after a pending request and cleanup aborts the current request',async()=>{
 const pending:(()=>void)[]=[],signals:AbortSignal[]=[];
 const poll=startForegroundRefresh(signal=>{signals.push(signal);return new Promise<void>(resolve=>pending.push(resolve));},{events:null});
 await flush();assert.equal(signals.length,1);void poll.refresh();void poll.refresh();pending[0]();await flush();assert.equal(signals.length,2);
 poll.stop();assert.equal(signals[1].aborted,true);pending[1]();await flush();assert.equal(signals.length,2);
});

const financeSource=readFileSync(new URL('../app/finance/FinanceWorkspace.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('finance.tsx',financeSource,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let refresh:ts.ArrowFunction|undefined;function visit(node:ts.Node){if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='refresh'&&node.initializer&&ts.isCallExpression(node.initializer))refresh=node.initializer.arguments[0] as ts.ArrowFunction;ts.forEachChild(node,visit);}visit(ast);assert.ok(refresh);
const script=ts.transpileModule('run.refresh='+refresh.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
class FixtureAccessError extends Error{code='42501';}
test('finance polls fetch full data only for changed stamps, preserve drafts, and recheck access',async()=>{
 const run:{refresh?:()=>Promise<void>}={},state:Record<string,unknown>={},stampRef={current:null as string|null},dirtyRef={current:false};let stamp='first',fullReads=0,revoked=false,deny=false;
 const snapshot={role:'owner',revision:1,data:{contracts:[]}};
 const context:FixtureContext={run,viewer:{local:false},operation:{current:0},mounted:{current:true},stampRef,dirtyRef,editingDialogRef:{current:false},revisionRef:{current:1},revokeRef:{current:()=>{revoked=true}},
  loadFinanceStamp:async()=>{if(deny)throw new FixtureAccessError();return {role:'owner',key:stamp};},loadFinance:async()=>{fullReads++;return snapshot;},FinanceStoreError:FixtureAccessError,structuredClone};
 for(const name of ['setRole','setData','setBase','setRevision','setRemote','setLoading','setMessage'])context[name]=(value:unknown)=>{state[name]=value;};
 new vm.Script(script).runInNewContext(context);
 await run.refresh!();await run.refresh!();assert.equal(fullReads,1);
 stamp='attachment-only-change';await run.refresh!();assert.equal(fullReads,2);
 dirtyRef.current=true;stamp='new-remote';await run.refresh!();assert.equal(fullReads,2);assert.equal(state.setRemote,true);
 deny=true;await run.refresh!();assert.equal(revoked,true);assert.equal(fullReads,2);
});
