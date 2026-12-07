import assert from 'node:assert/strict';
import test from 'node:test';
import { editProjectAllocation,participationRateChange,type EditableAllocation } from '../app/allocation-edit.ts';
import { resolveEmployeeInsurance,type InsuranceNotice,type NoticeAmounts } from '../app/hr/insurance.ts';
import { aggregateLabor,calculateLaborMonth } from '../app/hr/labor-engine.ts';
import { collectPageChanges,pageVersions,previewPageVersion } from '../app/workspace-restore.ts';
import { collectWorkspaceRevisions } from '../app/workspace-revisions.ts';
const person={id:'qa-person',joined:'2026-10',left:null,salaries:{'2026-10':3000,'2026-11':3000,'2026-12':3000}};
const fixture=()=>({id:'qa-project',status:'참여중',start:'2026-10',end:'2026-12',multiplier:false,phases:[{id:'phase-1',start:'2026-10',end:'2026-12'}],allocations:[] as EditableAllocation[]});
const mode=<T extends ReturnType<typeof fixture>>(p:T)=>editProjectAllocation(p,person.id,allocation=>({phaseKinds:{...allocation.phaseKinds,'phase-1':'현금'}}));
test('a project drafted before an employee was added accepts their kind/rate and calculates cash labor',()=>{
 const before=fixture(),selected=mode(before);const edited=editProjectAllocation(selected,person.id,(allocation,project)=>participationRateChange(allocation,project,'2026-10',20));
 assert.equal(before.allocations.length,0);assert.equal(edited.allocations.length,1);assert.equal(edited.allocations[0].phaseKinds?.['phase-1'],'현금');
 const amounts=['2026-10','2026-11','2026-12'].map(month=>calculateLaborMonth({project:edited,employee:person,month,asOfDate:'2026-11-25'}));assert.deepEqual(amounts.map(row=>row.amount),[600000,600000,600000]);assert.equal(aggregateLabor(amounts).cash,1800000);
});
test('successive kind, rate and monthly-kind edits preserve one row and other employees',()=>{
 const other={employeeId:'qa-other',kind:'현물' as const,rates:{'2026-10':7}},initial={...fixture(),allocations:[other]};
 let edited=editProjectAllocation(initial,person.id,{phaseKinds:{'phase-1':'MIX'},monthKinds:{'2026-10':'현금','2026-11':'현물'}});
 edited=editProjectAllocation(edited,person.id,(allocation,project)=>participationRateChange(allocation,project,'2026-10',12.5));
 edited=editProjectAllocation(edited,person.id,allocation=>({monthKinds:{...allocation.monthKinds,'2026-12':'현물'}}));
 assert.equal(edited.allocations.length,2);assert.equal(edited.allocations[0],other);assert.equal(edited.allocations[1].rates['2026-10'],12.5);assert.equal(edited.allocations[1].phaseKinds?.['phase-1'],'MIX');
 const cash=calculateLaborMonth({project:edited,employee:person,month:'2026-10',asOfDate:'2026-11-25'}),inkind=calculateLaborMonth({project:edited,employee:person,month:'2026-11',asOfDate:'2026-11-25'});assert.equal(cash.kind,'현금');assert.equal(inkind.kind,'현물');assert.equal(cash.amount,375000);assert.equal(inkind.amount,375000);
 assert.equal(initial.allocations.length,1);
});
test('editing a rate retains later distinct rates and rejects out-of-period or ambiguous rows',()=>{
 const selected=mode(fixture());selected.allocations[0].rates={'2026-10':0,'2026-11':15,'2026-12':0};
 const edited=editProjectAllocation(selected,person.id,(allocation,project)=>participationRateChange(allocation,project,'2026-10',20));assert.deepEqual(edited.allocations[0].rates,{'2026-10':20,'2026-11':15,'2026-12':0});
 assert.throws(()=>editProjectAllocation(selected,person.id,(allocation,project)=>participationRateChange(allocation,project,'2026-09',20)));assert.throws(()=>editProjectAllocation({...selected,allocations:[...selected.allocations,...selected.allocations]},person.id,{kind:'현금'}));
});
test('joining-month omitted insurance stays zero per type while billed insurance and wages remain in labor',()=>{
 const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:200000,careBilledTotal:20000},{type:'pension',employee:135000,employer:135000},{type:'employment',employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},{type:'accident',billedEmployerTotal:10000,wageClaimIncluded:1000}];
 const notices:InsuranceNotice[]=sources.map((source,index)=>({id:'qa-notice-'+source.type,type:source.type,month:'2026-10',version:1,sourceHash:'a'.repeat(64),uploadedAt:'2026-10-31T00:00:00Z',entries:[{employeeId:index<2?person.id:'qa-other',employeeName:'검토용 직원',source}]}));
 const edited=editProjectAllocation(mode(fixture()),person.id,(allocation,project)=>participationRateChange(allocation,project,'2026-10',20));
 const result=calculateLaborMonth({project:{...edited,laborMethod:'actual-insurance'},employee:person,month:'2026-10',asOfDate:'2026-11-25',notices});assert.equal(result.employerInsurance,355000);assert.equal(result.amount,671000);assert.deepEqual(result.issues,[]);
 assert.equal(resolveEmployeeInsurance(notices,person,'2026-10','employment').status,'unbilled');assert.equal(resolveEmployeeInsurance(notices,person,'2026-10','accident').status,'unbilled');assert.equal(resolveEmployeeInsurance(notices,person,'2026-10','health').status,'actual');
 assert.equal(resolveEmployeeInsurance(notices.filter(notice=>notice.type!=='employment'),person,'2026-10','employment').status,'missing');assert.equal(resolveEmployeeInsurance(notices,{...person,joined:'2026-09'},'2026-10','employment').status,'unbilled');
});

test('the first missing participation row can be restored through page history without changing employees',()=>{
 const project={...fixture(),lines:[],phases:[{...fixture().phases[0],label:'1차년도',cashBudget:0,inkindBudget:0,laborChecks:{}}]},before={employees:[{...person,name:'검토직원'}],projects:[project]};
 const updated=editProjectAllocation(mode(project),person.id,(allocation,current)=>participationRateChange(allocation,current,'2026-10',20));
 const after={...before,projects:[{...project,...updated}]},history=[{id:'initial-participation-save',updatedAt:'2026-11-25T00:00:00Z',actorName:'검토 관리자',revisions:collectWorkspaceRevisions(before,after),pageChanges:collectPageChanges(before,after)}],scope={projectId:project.id,area:'labor' as const,title:'인건비'};
 const initial=pageVersions(history,scope).find(version=>version.initial)!;assert.ok(initial);
 const restored=previewPageVersion(after,history,scope,initial.id);assert.ok(restored);assert.equal(restored.data.projects[0].allocations.length,0);assert.deepEqual(restored.data.employees,before.employees);
 const tampered=structuredClone(history);(tampered[0].pageChanges[0].patches[0] as {before:unknown}).before={employeeId:'unknown-person',kind:'현금',rates:{}};
 assert.equal(previewPageVersion(after,tampered,scope,initial.id),null);
});
