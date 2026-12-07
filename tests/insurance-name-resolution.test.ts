import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveInsuranceNameLinks} from '../app/hr/name-links.ts';
import {matchSavedOriginal} from '../app/hr/original-match.ts';
import {researcherData} from '../app/hr/researcher-data.ts';
import type {InsuranceNotice,NoticeAmounts} from '../app/hr/insurance.ts';
import type {LocalOriginal} from '../app/hr/pdf-browser.ts';
const employees=[{id:'current-a',name:'SYNTHETIC_ALIAS',joined:'2024-01',left:null,salaries:{'2026-09':3000}},{id:'current-b',name:'SYNTHETIC_OTHER',joined:'2024-01',left:null,salaries:{'2026-09':3000}}];
const links=[{documentName:'SYNTHETIC FULL NAME',employeeId:'current-a'}];
const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:200000,careBilledTotal:20000},{type:'pension',employee:135000,employer:135000},{type:'employment',employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},{type:'accident',billedEmployerTotal:10000,wageClaimIncluded:1000}];
function notices(id='legacy-a'):InsuranceNotice[]{return sources.map(source=>({id:source.type,type:source.type,month:'2026-09',version:1,uploadedAt:'2026-09-21',sourceHash:'a'.repeat(64),entries:[{employeeId:id,employeeName:'SYNTHETIC FULL NAME',source}]}));}
test('saved document identity links reach payroll and researcher exports without rewriting notices',()=>{
 const original=notices(),before=JSON.stringify(original),resolved=resolveInsuranceNameLinks(original,employees,links);
 assert.equal(resolved.issues.length,0);assert.ok(resolved.notices.every(n=>n.entries[0].employeeId==='current-a'));assert.equal(JSON.stringify(original),before);
 const phase={id:'one',start:'2026-09',end:'2026-09',label:'synthetic'};
 const data=researcherData({project:{id:'P',alias:'SYNTHETIC',status:'참여중',start:phase.start,end:phase.end,multiplier:false,laborMethod:'actual-insurance',phases:[phase],allocations:[{employeeId:'current-a',kind:'현금',rates:{'2026-09':20}}]},phase,employees:[employees[0]],notices:resolved.notices,profiles:[{employeeId:'current-a',version:1,hireDate:'2024-01-01',effective:{}}],asOfDate:'2026-10-29',final:true});
 assert.equal(data.issues.length,0);assert.equal(data.blocks[0].name,'SYNTHETIC_ALIAS');assert.equal(typeof data.blocks[0].cells[0][1].value,'number');assert.equal(data.blocks[0].cells[0][2].cached,377000);
});
test('existing other staff IDs, stale links and unconfirmed similar names are never reassigned',()=>{
 const current=notices('current-b'),result=resolveInsuranceNameLinks(current,employees,links);assert.equal(result.notices[0].entries[0].employeeId,'current-b');assert.ok(result.issues.every(i=>i.reason==='conflict'));
 for(const registry of [[],[{...links[0],employeeId:'deleted'}]]){const original=notices(),resolved=resolveInsuranceNameLinks(original,employees,registry);assert.equal(resolved.notices[0].entries[0].employeeId,'legacy-a');assert.equal(resolved.issues.length,4);}
 const similar=notices();similar[0].entries[0].employeeName='SYNTHETIC FULL NAM';assert.equal(resolveInsuranceNameLinks(similar,employees,links).notices[0].entries[0].employeeId,'legacy-a');
});
test('duplicate aliases never merge two source rows or overwrite a current employee amount',()=>{
 const original=notices();original[0].entries.push({...original[0].entries[0],employeeId:'legacy-b'});
 const resolved=resolveInsuranceNameLinks(original,employees,links);assert.deepEqual(resolved.notices[0].entries.map(e=>e.employeeId),['legacy-a','legacy-b']);assert.equal(resolved.issues.filter(i=>i.reason==='duplicate').length,2);
 original[0].entries[0].employeeId='current-a';const one=resolveInsuranceNameLinks(original,employees,links);assert.deepEqual(one.notices[0].entries.map(e=>e.employeeId),['current-a','legacy-b']);
});
function original():LocalOriginal{return {hash:'a'.repeat(64),bytes:new Uint8Array(),mapping:{'row-1':'current-a'},parsed:{type:'health',month:'2026-09',people:[{key:'row-1',name:'SYNTHETIC FULL NAME',source:sources[0]}]}} as unknown as LocalOriginal;}
test('same-hash legacy originals reuse a confirmed identity even when document and ERP names differ',()=>{
 const saved=notices('current-a')[0];saved.entries[0].employeeName='SYNTHETIC_ALIAS';const value=original();matchSavedOriginal(value,saved);assert.equal(value.mapping['row-1'],'current-a');
});
test('original relinking rejects duplicate rows, amount changes and wrong hashes atomically',()=>{
 const saved=notices('current-a')[0];saved.entries[0].employeeName='SYNTHETIC_ALIAS';
 for(const kind of ['duplicate','amount','hash','wrong-source-row']){
  const value=original(),notice=structuredClone(saved);
  if(kind==='duplicate'){value.parsed.people.push({...value.parsed.people[0],key:'row-2'});value.mapping['row-2']='current-a';}
  if(kind==='amount')value.parsed.people[0].source={type:'health',healthBilledTotal:1,careBilledTotal:2};
  if(kind==='hash')value.hash='b'.repeat(64);
  if(kind==='wrong-source-row')notice.entries[0].sourceRow='row-99';
  const before=JSON.stringify(value.mapping);assert.throws(()=>matchSavedOriginal(value,notice));assert.equal(JSON.stringify(value.mapping),before);
 }
});
