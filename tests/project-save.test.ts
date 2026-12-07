import {workspaceSource} from './fixtures/workspace-source.ts';
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
import {projectSavePatches,staleProjectEdits,retainUnsubmittedDrafts} from '../app/project-save.ts';
import {applyPatches,diffData,findConflicts,pathKey,valueAt} from '../app/collaboration.ts';
import {collectWorkspaceRevisions,type ItemRevision} from '../app/workspace-revisions.ts';
import {collectProjectInfoRevisions} from '../app/project-info-history.ts';
import {collectPageChanges,pageVersions,previewPageVersion} from '../app/workspace-restore.ts';
import {assertWorkspaceShape,emptyWorkspace} from '../app/empty-workspace.ts';
import {boundedSave,saveFailureMessage,saveProgressLabel,SaveRejectedError} from '../app/save-attempt.ts';
import {saveWorkspace} from '../app/workspace-save.ts';
const abortable=<T extends object>(value:T)=>({...value,abortSignal:(_signal:AbortSignal)=>value});
const fixture=()=>({projects:[{id:'a',alias:'가람',name:'과제 원문',program:'기존 사업',governmentTotal:123,phases:[{id:'a-1',label:'1차년도',laborChecks:{},start:'2026-01',end:'2026-12',cashBudget:0,inkindBudget:0}],lines:[],allocations:[]},{id:'b',alias:'누리',name:'다른 과제',phases:[{id:'b-1',label:'1차년도',laborChecks:{},start:'2026-01',end:'2026-12',cashBudget:0,inkindBudget:0}],lines:[],allocations:[]}],employees:[{id:'e',name:'고운서',salaries:{'2026-01':100}}],history:[],settings:{}});
test('dialog save persists only the selected project and leaves other salary drafts unsaved',()=>{
 const base=fixture(),current=structuredClone(base),opened=structuredClone(current.projects[0]);current.employees[0].salaries['2026-01']=200;
 const draft={...opened,alias:'다온'};const patches=projectSavePatches(base,current,opened,draft);
 const server=applyPatches(base,patches);assert.equal(server.projects[0].alias,'다온');assert.equal(server.employees[0].salaries['2026-01'],100);
 const ui=retainUnsubmittedDrafts(server,base,current,current,patches);assert.equal(ui.employees[0].salaries['2026-01'],200);assert.equal(ui.projects[0].alias,'다온');
});
test('remote fields changed while a dialog was open survive; same-field edits are rejected',()=>{
 const old=fixture(),opened=structuredClone(old.projects[0]),latest=structuredClone(old);latest.projects[0].program='다른 사용자의 수정';
 const draft={...opened,alias:'다온'};const patches=projectSavePatches(latest,latest,opened,draft).map(p=>({...p,before:valueAt(old,p.path)}));
 assert.equal(staleProjectEdits(latest,patches).length,0);assert.equal(applyPatches(latest,patches).projects[0].program,'다른 사용자의 수정');
 latest.projects[0].alias='먼저 저장됨';assert.equal(staleProjectEdits(latest,patches).length,1);
});
test('a new project cannot reuse an existing id and a deleted project cannot be resurrected',()=>{
 const base=fixture(),draft=base.projects[0];assert.throws(()=>projectSavePatches(base,base,draft,draft,true));
 const changed={...draft,alias:'수정'};assert.throws(()=>projectSavePatches(base,{...base,projects:[]},draft,changed));
 const patches=projectSavePatches(base,base,{...draft,id:'new'},{...draft,id:'new'},true);assert.equal(staleProjectEdits(base,patches).length,0);
 const after=applyPatches(base,patches);assert.equal(after.projects.length,3);
});
test('typing during a server save survives its successful response',()=>{
 const base=fixture(),submitted=structuredClone(base);submitted.projects[0].alias='저장할 값';const patches=projectSavePatches(base,submitted,base.projects[0],submitted.projects[0]);
 const live=structuredClone(submitted);live.projects[0].alias='요청 중 새 입력';live.projects[1].name='다른 새 입력';const saved=applyPatches(base,patches),ui=retainUnsubmittedDrafts(saved,base,submitted,live,patches);
 assert.equal(saved.projects[0].alias,'저장할 값');assert.equal(ui.projects[0].alias,'요청 중 새 입력');assert.equal(ui.projects[1].name,'다른 새 입력');
});
const source=workspaceSource(),ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const normalize=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='normalize');assert.ok(normalize);
const execute=ts.transpileModule(normalize.getText(ast)+';normalize(input);',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const normalized=(input:unknown)=>new vm.Script(execute).runInNewContext({input,assertWorkspaceShape,sortEmployees:(v:any)=>v,applyDataMigrations:(v:any)=>v,categoryForStandard:(v:any)=>v});

test('an explicitly initialized empty company loads without reseeding example projects',()=>{
 const after=normalized(emptyWorkspace());
 assert.equal(after.projects.length,0);assert.equal(after.employees.length,0);
 assert.equal(after.settings.emptyWorkspaceVersion,1);
});
test('an empty first alias cannot reset project names, funding, history or monetary zeroes',()=>{
 const data=fixture();data.projects[0].alias='';data.projects[1].alias='특별 과제';data.history=[];const after=normalized(data);
 assert.equal(after.projects[0].alias,'');assert.equal(after.projects[0].governmentTotal,123);assert.equal(after.projects[0].program,'기존 사업');assert.equal(after.projects[0].phases[0].cashBudget,0);assert.equal(after.projects[1].alias,'특별 과제');
 assert.throws(()=>normalized({projects:[],employees:[]}));assert.throws(()=>normalized({projects:data.projects}));
});
test('mixed-format input converts only the legacy project, keeps explicit fields and performs no reseeding',()=>{
 const data=fixture();const legacy:any={...data.projects[0],categories:[],program:'보존할 사업',governmentTotal:0};delete legacy.alias;legacy.phases[0].cashBudget=2;
 const after=normalized({...data,projects:[legacy,data.projects[1]],history:[{id:'kept'}]});assert.equal(after.projects[0].phases[0].cashBudget,2000);assert.equal(after.projects[0].governmentTotal,0);assert.equal(after.projects[0].program,'보존할 사업');assert.equal(after.projects[1].phases[0].cashBudget,0);assert.equal(after.history[0].id,'kept');
});

const workspaceSaveSource = ast.statements.flatMap(statement => {
 if (!ts.isVariableStatement(statement)) return [];
 return statement.declarationList.declarations
  .filter(declaration => ['runWorkspaceSave','commitPatches','saveCurrent','restorePageVersion'].includes(declaration.name.getText(ast)))
  .map(declaration => 'const '+declaration.getText(ast)+';');
}).join('\n');
const workspaceSaveScript = ts.transpileModule(workspaceSaveSource+'\nrun.saveCurrent=saveCurrent;run.restorePageVersion=restorePageVersion;', {
 compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

test('edits made during the first server write stay in the draft and a second save does not race', async()=>{
 const base = fixture();
 let current = structuredClone(base);
 current.projects[0].phases[0].cashBudget = 100;
 current.projects[1].name = '저장할 과제명';
 current.employees[0].salaries['2026-01'] = 200;
 const workspaceData = { current };
 const pendingPatches = diffData(base, current);
 const revision = '2026-11-12T00:00:00.000Z';
 let respond!: (value: unknown) => void;
 const firstLookup = new Promise(resolve => { respond = resolve; });
 let reads = 0;
 const writes: { payload: Omit<typeof base,'history'> & {history:{actorName:string;updatedAt:string;revisions:ItemRevision[]}[]}; updated_at: string }[] = [];
 const supabase = { from: () => ({
  select: () => ({ eq: () => abortable({ maybeSingle: () => { reads++; return firstLookup; } }) }),
  update: (write: typeof writes[number]) => {
   writes.push(write);
   return { eq: () => ({ eq: () => ({ select: () => abortable({ maybeSingle: () => firstLookup }) }) }) };
  },
 }) };
 const run: { saveCurrent?: () => Promise<void> } = {};
 const setBusy: boolean[] = [];
 const ignore = () => {};
 new vm.Script(workspaceSaveScript).runInNewContext({
  boundedSave,saveFailureMessage,saveProgressLabel,SaveRejectedError,saveWorkspace,
  run, baseData: base, baseUpdatedAt: revision, workspaceData, pendingPatches, saveBusy: false,
  saveInFlight: { current: false }, workspaceChanges: { current: 0 }, dbLoaded: true,
  viewer: { role: 'editor', userId: 'demo', displayName: 'Demo', email: 'demo@example.invalid' },
  rawSetData: (next: typeof base | ((value: typeof base)=>typeof base)) => { current = typeof next === 'function' ? next(current) : next; },
  setSaveBusy: (busy: boolean) => setBusy.push(busy), setBaseData: ignore, setBaseUpdatedAt: ignore,
  setSaved: ignore, setRemoteNotice: ignore, setConflictDialog: ignore,
  uid: ()=>'history-id', patchDescription: ()=>'edited', pageLabels: { expenses:'사업비' },
  pageCategories: { expenses:'expenses' }, tab: 'expenses', supabase,
  normalize: (value: unknown)=>value, syncNotifications: (value: unknown)=>value,
  loadStoredData: async(row: {payload: unknown})=>row.payload,
  withoutHistory: ({history:_,...value}: typeof base)=>value,
  applyPatches, diffData, findConflicts, pathKey, valueAt, retainUnsubmittedDrafts, collectWorkspaceRevisions, collectProjectInfoRevisions, collectPageChanges,
 });
 const save = run.saveCurrent!();
 assert.equal(reads,0);
 current = structuredClone(current);
 current.projects[0].phases[0].cashBudget = 300;
 current.employees[0].salaries['2026-01'] = 400;
 workspaceData.current = current;
 const repeated = run.saveCurrent!();
 respond({ data: writes[0] });
 await Promise.all([save,repeated]);
 assert.equal(reads,0);
 assert.equal(writes.length,1);
 assert.equal(writes[0].payload.projects[0].phases[0].cashBudget,100);
 assert.equal(writes[0].payload.employees[0].salaries['2026-01'],200);
 const [entry]=writes[0].payload.history;
 assert.equal(entry.actorName,'Demo');
 assert.equal(entry.updatedAt,writes[0].updated_at);
 const [budget]=entry.revisions.filter(item=>item.group==='expense-budget');
 assert.deepEqual(budget.changes.map(change=>[change.field,change.before,change.after]),[['cashBudget',0,100]]);
 const [information]=entry.revisions.filter(item=>item.group==='project-info');
 assert.equal(information.projectId,'b');
 assert.deepEqual(information.changes.map(change=>[change.field,change.before,change.after]),[['name','다른 과제','저장할 과제명']]);
 assert.equal(current.projects[0].phases[0].cashBudget,300);
 assert.equal(current.employees[0].salaries['2026-01'],400);
 assert.deepEqual(setBusy,[true,false]);
});

test('restore saves a new entry through the version check and stops for concurrent changes or viewers',async()=>{
 const initial=fixture(),base=structuredClone(initial);
 base.projects[0].phases[0].cashBudget=300;
 const scope={projectId:'a',area:'expense',title:'사업비'} as const;
 const updatedAt='2026-11-13T03:00:00.000Z';
 const originalSave={id:'change',updatedAt,revisions:collectWorkspaceRevisions(initial,base),pageChanges:collectPageChanges(initial,base)};
 const history=[originalSave];
 const saved={...base,history};
 const selected=pageVersions(history,scope).at(-1)!;
 const preview=previewPageVersion(saved,history,scope,selected.id);
 assert.ok(preview);
 for(const scenario of ['restore','newer','race','viewer'] as const){
  const run:{restorePageVersion?:()=>Promise<void>}={};
  const ignore=()=>{};
  let writes=0,reads=0,closed=false;
  let written:typeof saved&{history:(typeof originalSave&{restoredFrom?:string})[]}|undefined;
  let comparedAt:string|undefined;
  const supabase={from:()=>({
   select:()=>({eq:()=>abortable({maybeSingle:async()=>{
    reads++;
    return {data:{payload:saved,updated_at:scenario==='newer'?'2026-11-13T03:00:01.000Z':updatedAt}};
   }})}),
   update:(value:{payload:NonNullable<typeof written>;updated_at:string})=>{
    writes++;written=value.payload;
    return {eq:()=>({eq:(_column:string,version:string)=>{comparedAt=version;return {select:()=>abortable({maybeSingle:async()=>({data:scenario==='race'?null:value})})};}})};
   },
  })};
  new vm.Script(workspaceSaveScript).runInNewContext({
   boundedSave,saveFailureMessage,saveProgressLabel,SaveRejectedError,saveWorkspace,
   run,supabase,baseData:saved,baseUpdatedAt:updatedAt,workspaceData:{current:saved},dbLoaded:true,
   revisionScope:scope,selectedVersion:selected,versionPreview:preview,dirty:false,hrDirty:false,
   saveInFlight:{current:false},workspaceChanges:{current:0},
   viewer:{role:scenario==='viewer'?'viewer':'editor',userId:'editor',displayName:'검토자',email:'editor@example.invalid'},
   setSaveBusy:ignore,setBaseData:ignore,setBaseUpdatedAt:ignore,rawSetData:ignore,setRestoreMessage:ignore,
   setSaved:ignore,setRemoteNotice:ignore,setConflictDialog:ignore,closeRevisionHistory:()=>{closed=true},
   uid:()=> 'restore-id',patchDescription:()=> 'edited',pageLabels:{expenses:'사업비'},pageCategories:{expenses:'사업비'},tab:'expenses',
   normalize:(value:unknown)=>value,syncNotifications:(value:unknown)=>value,loadStoredData:async(row:{payload:unknown})=>row.payload,
   applyPatches,diffData,findConflicts,pathKey,valueAt,retainUnsubmittedDrafts,collectWorkspaceRevisions,collectProjectInfoRevisions,collectPageChanges,previewPageVersion,
  });
  await run.restorePageVersion!();
  assert.equal(reads,scenario==='viewer'?0:1);
  assert.equal(writes,scenario==='restore'||scenario==='race'?1:0);
  assert.equal(closed,scenario==='restore');
  if(scenario==='restore'){
   assert.equal(comparedAt,updatedAt);
   assert.equal(written?.projects[0].phases[0].cashBudget,0);
   assert.equal(written?.history[0].restoredFrom,selected.id);
   assert.equal(written?.history[1].id,originalSave.id);
  }
 }
});

test('a timed-out write releases the button; retry saves newer input and a late response cannot undo it',async()=>{
 const base=fixture();let current=structuredClone(base);current.projects[0].phases[0].cashBudget=100;
 const workspaceData={current},revision='2026-11-20T00:00:00.000Z';
 let releaseFirst!:(value:unknown)=>void;const first=new Promise(resolve=>{releaseFirst=resolve});
 let reads=0;const writes:{payload:typeof base;updated_at:string}[]=[],busy:boolean[]=[],messages:string[]=[];
 const supabase={from:()=>({
  select:()=>({eq:()=>abortable({maybeSingle:()=>++reads===1?first:Promise.resolve({data:{payload:base,updated_at:revision}})})}),
  update:(write:typeof writes[number])=>{writes.push(write);const delayed=writes.length===1;return {eq:()=>({eq:()=>({select:()=>abortable({maybeSingle:()=>delayed?first:Promise.resolve({data:write})})})})};},
 })};
 const run:{saveCurrent?:()=>Promise<void>}={},ignore=()=>{};
 new vm.Script(workspaceSaveScript).runInNewContext({
  boundedSave:(operation:Parameters<typeof boundedSave>[0],options:Parameters<typeof boundedSave>[1])=>boundedSave(operation,{...options,timeoutMs:20}),saveFailureMessage,saveProgressLabel,SaveRejectedError,saveWorkspace,
  run,supabase,baseData:base,baseUpdatedAt:revision,workspaceData,dbLoaded:true,
  saveInFlight:{current:false},workspaceChanges:{current:0},viewer:{role:'editor',userId:'fixture',displayName:'검사 계정',email:'editor@example.invalid'},
  setSaveBusy:(value:boolean)=>busy.push(value),setSaved:(value:string)=>messages.push(value),setBaseData:ignore,setBaseUpdatedAt:ignore,setRemoteNotice:ignore,setConflictDialog:ignore,
  rawSetData:(next:typeof base|((value:typeof base)=>typeof base))=>{current=typeof next==='function'?next(current):next},
  uid:()=> 'history-id',patchDescription:()=> 'edited',pageLabels:{expenses:'사업비'},pageCategories:{expenses:'사업비'},tab:'expenses',
  normalize:(value:unknown)=>value,syncNotifications:(value:unknown)=>value,loadStoredData:async(row:{payload:unknown})=>row.payload,
  withoutHistory:({history:_,...data}:typeof base)=>data,
  applyPatches,diffData,findConflicts,pathKey,valueAt,retainUnsubmittedDrafts,collectWorkspaceRevisions,collectProjectInfoRevisions,collectPageChanges,
 });
 await run.saveCurrent!();assert.deepEqual(busy,[true,false]);assert.equal(writes.length,1);assert.equal(current.projects[0].phases[0].cashBudget,100);assert.match(messages.at(-1)!,/응답 지연/);
 current=structuredClone(current);current.projects[0].phases[0].cashBudget=300;workspaceData.current=current;
 await run.saveCurrent!();assert.equal(writes.length,2);assert.equal(writes[1].payload.projects[0].phases[0].cashBudget,300);
 releaseFirst({data:writes[0]});await new Promise(setImmediate);
 assert.equal(writes.length,2);assert.equal(current.projects[0].phases[0].cashBudget,300);assert.equal(messages.at(-1),'사업비 저장 완료');assert.deepEqual(busy,[true,false,true,false]);
});
