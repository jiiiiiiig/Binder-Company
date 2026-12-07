import test from 'node:test';
import assert from 'node:assert/strict';
import {collectWorkspaceRevisions,formatRevisionValue,scopedWorkspaceRevisions} from '../app/workspace-revisions.ts';
import {collectPageChanges,pageVersions,previewPageVersion,revisionHighlights} from '../app/workspace-restore.ts';
import {applyPatches} from '../app/collaboration.ts';

const makeProject=(id:string)=>({
  id,
  lines:[{id:'line',title:'교육 내역',category:'activities',phaseId:'phase',cash:1500,inkind:0,executed:false,evidence:false,memo:''}],
  phases:[{id:'phase',label:'1차년도',cashBudget:2000,inkindBudget:0,laborCashBudget:1200,laborChecks:{} as Record<string,{cash:boolean;inkind:boolean}>}],
  allocations:[{employeeId:'worker',kind:'현금',rates:{'2026-10':20,'2026-11':20},excluded:{} as Record<string,boolean>}],
});
const fixture=()=>({employees:[{id:'worker',name:'이하늘',salary:500}],projects:[makeProject('first'),makeProject('second')],privateData:{token:'not-a-revision'}});

test('revisions track committed old and new values by stable project, item, field and month',()=>{
  const before=fixture(),after=structuredClone(before);
  after.projects[0].lines[0].title='새 이름';
  after.projects[0].lines[0].cash=0;
  after.projects[0].allocations[0].rates['2026-10']=31.125;
  after.projects[0].allocations[0].rates['2026-11']=32;
  after.projects[0].allocations[0].excluded['2026-11']=true;
  after.projects[0].phases[0].laborChecks['2026-11']={cash:true,inkind:false};
  after.projects[1].lines[0].cash=2500;
  after.projects[1].allocations[0].rates['2026-11']=60;
  after.employees[0].salary=700;
  const revisions=collectWorkspaceRevisions(before,after);
  const history=[{id:'save',actorName:'테스트 수정자',updatedAt:'2026-11-12T00:11:22Z',revisions},{id:'legacy',updatedAt:'2026-10-01T10:00:00Z'}];
  const [record]=scopedWorkspaceRevisions(history,{projectId:'first',area:'expense',title:'사업비',target:{group:'expense-line',itemId:'line'},field:'cash'});
  assert.equal(record.actor,'테스트 수정자');
  assert.equal(record.updatedAt,history[0].updatedAt);
  assert.equal(record.items[0].label,'새 이름');
  assert.deepEqual(record.items[0].changes.map(change=>[change.field,change.before,change.after,change.unit]),[['cash',1500,0,'원']]);
  const [person]=scopedWorkspaceRevisions(history,{projectId:'first',area:'labor',title:'인건비',target:{group:'labor-person',itemId:'worker'},month:'2026-11'});
  assert.deepEqual(person.items[0].changes.map(change=>[change.field,change.before,change.after]),[['rate',20,32],['excluded',false,true]]);
  const checks=revisions.find(item=>item.projectId==='first'&&item.group==='labor-budget')?.changes;
  assert.deepEqual(checks?.map(change=>[change.field,change.before,change.after]),[['cash',false,true]]);
  assert.ok(!JSON.stringify(revisions).includes('salary'));
  assert.ok(!JSON.stringify(revisions).includes('not-a-revision'));
});

test('deleted expense rows remain in project history; zero, blank and no change are distinct',()=>{
  const before=fixture(),after=structuredClone(before);
  assert.deepEqual(collectWorkspaceRevisions(before,after),[]);
  after.projects[0].lines=[];
  const revisions=collectWorkspaceRevisions(before,after);
  const [record]=scopedWorkspaceRevisions([{id:'deleted',updatedAt:'2026-11-12T09:00:00Z',revisions}],{projectId:'first',area:'expense',title:'사업비'});
  assert.equal(record.items[0].label,'교육 내역');
  const status=record.items[0].changes.find(change=>change.field==='status');
  assert.equal(status?.before,'등록됨');
  assert.equal(status?.after,'삭제됨');
  const amount=record.items[0].changes.find(change=>change.field==='inkind')!;
  assert.equal(formatRevisionValue(amount.before,amount.unit),'0원');
  assert.equal(formatRevisionValue(amount.after,amount.unit),'비어 있음');
});

const expenseScope={projectId:'first',area:'expense',title:'사업비'} as const;
const laborScope={projectId:'first',area:'labor',title:'인건비'} as const;
const recorded=(id:string,previous:ReturnType<typeof fixture>,saved:ReturnType<typeof fixture>)=>({
  id,updatedAt:'2026-11-13T02:00:00Z',actorName:'검토자',
  revisions:collectWorkspaceRevisions(previous,saved),
  pageChanges:collectPageChanges(previous,saved),
});
const persisted=<T,>(record:T):T=>JSON.parse(JSON.stringify(record,(_key,value)=>
  value&&typeof value==='object'&&!Array.isArray(value)
    ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)))
    :value));

test('selects a whole save, highlights every changed cell, and restores only that project page',()=>{
  const base=fixture(),v1=structuredClone(base);
  v1.projects[0].lines[0].cash=1700;
  v1.projects[0].lines[0].memo='첫 메모';
  const v2=structuredClone(v1);
  v2.projects[0].lines=[];
  v2.projects[0].allocations[0].rates['2026-11']=30;
  v2.projects[1].lines[0].cash=7800;
  v2.employees[0].salary=700;
  const history=persisted([recorded('v2',v1,v2),recorded('v1',base,v1)]);
  const versions=pageVersions(history,expenseScope);
  assert.deepEqual(versions.map(version=>version.id),['v2','v1','page-history-start:v1']);
  const highlight=revisionHighlights(versions[1].items);
  assert.ok(highlight('expense-line','line','cash'));
  assert.ok(highlight('expense-line','line','memo'));
  assert.ok(!highlight('expense-line','line','inkind'));
  const preview=previewPageVersion(persisted(v2),history,expenseScope,'v1');
  assert.ok(preview);
  assert.deepEqual(preview.data.projects[0].lines,v1.projects[0].lines);
  assert.deepEqual(preview.data.projects[0].allocations,v2.projects[0].allocations);
  assert.deepEqual(preview.data.projects[1],v2.projects[1]);
  assert.deepEqual(preview.data.employees,v2.employees);
  assert.deepEqual(applyPatches(persisted(v2),preview.patches),preview.data);
  const initial=previewPageVersion(persisted(v2),history,expenseScope,versions[2].id);
  assert.deepEqual(initial?.data.projects[0].lines,base.projects[0].lines);
});

test('replays legacy scalar history and shared labor budgets without restoring unrelated expense rows',()=>{
  const base=fixture(),v1=structuredClone(base),v2=structuredClone(base);
  v1.projects[0].allocations[0].rates['2026-11']=35;
  v1.projects[0].phases[0].laborCashBudget=1600;
  v1.projects[0].phases[0].laborChecks['2026-11']={cash:true,inkind:false};
  v2.projects[0].allocations[0].rates['2026-11']=40;
  v2.projects[0].phases[0].laborCashBudget=1900;
  v2.projects[0].phases[0].laborChecks['2026-11']={cash:true,inkind:false};
  v2.projects[0].lines[0].cash=3900;
  const legacy={id:'legacy',updatedAt:'2026-11-12T05:00:00Z',revisions:collectWorkspaceRevisions(base,v1)};
  const history=persisted([recorded('v2',v1,v2),legacy]);
  const initial=previewPageVersion(v2,history,laborScope,'page-history-start:legacy');
  assert.equal(initial?.data.projects[0].allocations[0].rates['2026-11'],20);
  assert.equal(initial?.data.projects[0].phases[0].laborCashBudget,1200);
  assert.equal(initial?.data.projects[0].phases[0].laborChecks['2026-11']?.cash,false);
  assert.equal(initial?.data.projects[0].lines[0].cash,3900);
  const expense=previewPageVersion(v2,history,expenseScope,'legacy');
  assert.equal(expense?.data.projects[0].phases[0].laborCashBudget,1600);
  assert.equal(expense?.data.projects[0].allocations[0].rates['2026-11'],40);
  assert.ok(revisionHighlights(pageVersions(history,expenseScope)[0].items)('labor-budget','phase','laborCashBudget'));
});

test('does not guess across an incomplete history or overwrite an unrecorded newer value',()=>{
  const base=fixture(),after=structuredClone(base);
  after.projects[0].lines[0].cash=2000;
  const saved=recorded('v1',base,after);
  assert.equal(previewPageVersion(after,[{id:'gap',updatedAt:saved.updatedAt},saved],expenseScope,'v1'),null);
  const newer=structuredClone(after);
  newer.projects[0].lines[0].cash=3000;
  assert.equal(previewPageVersion(newer,[saved],expenseScope,'page-history-start:v1'),null);
  const oldDeleted=structuredClone(base);
  oldDeleted.projects[0].lines=[];
  const legacy={id:'deleted',updatedAt:saved.updatedAt,revisions:collectWorkspaceRevisions(base,oldDeleted)};
  assert.equal(previewPageVersion(oldDeleted,[legacy],expenseScope,'page-history-start:deleted'),null);
});
