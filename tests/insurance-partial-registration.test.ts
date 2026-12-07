import test from 'node:test';import assert from 'node:assert/strict';
import {planInsuranceReimport,partialInsuranceFingerprint,assertInsuranceWriteReceipt} from '../app/hr/insurance-reimport.ts';
import {matchSavedOriginal} from '../app/hr/original-match.ts';import {resolveEmployeeInsurance,type InsuranceNotice} from '../app/hr/insurance.ts';
import type {LocalOriginal} from '../app/hr/pdf-browser.ts';
const source={type:'health' as const,healthBilledTotal:40000,careBilledTotal:5000};
const entry=(id:string,amount=40000)=>({employeeId:id,employeeName:'검토'+id,sourceRow:'row-'+id,source:{...source,healthBilledTotal:amount}});
const notice=(entries:InsuranceNotice['entries'],version:number):InsuranceNotice=>({id:'qa-'+version,type:'health',month:'2026-11',version,entries,uploadedAt:'2026-11-25',sourceHash:'a'.repeat(64)});
test('부분반영 지문은 단일 원본 해시와 다르고 재업로드시 무한 버전 증가를 막는다',async()=>{
 const old=notice([entry('1'),entry('2')],1),incoming=notice([entry('1',50000),entry('3')],2);
 const plan=planInsuranceReimport(old,incoming,1);assert.equal(plan.action,'merge');const merged={...plan.merged,sourceHash:await partialInsuranceFingerprint(old.sourceHash,incoming.sourceHash)};
 assert.notEqual(merged.sourceHash,old.sourceHash);assert.match(merged.sourceHash,/^[a-f0-9]{64}$/);
 assertInsuranceWriteReceipt(merged,structuredClone(merged));
 assert.equal(planInsuranceReimport(merged,{...incoming,version:3},1).action,'unchanged-partial');
 const original={hash:incoming.sourceHash,bytes:new Uint8Array(),mapping:{'row-1':'1','row-3':'3'},parsed:{type:'health',month:'2026-11',pages:[],people:incoming.entries.map(e=>({key:e.sourceRow!,name:e.employeeName,source:e.source,fragments:[]}))}} as LocalOriginal;
 assert.throws(()=>matchSavedOriginal(original,merged),'혼합 저장을 선택한 PDF 하나의 증빙으로 연결하지 않음');
 for(const id of ['1','2','3'])assert.equal(resolveEmployeeInsurance([merged],{id,joined:'2025-01'},'2026-11','health').status,'actual');
 const complete=notice([entry('1',50000),entry('2'),entry('3')],3);assert.equal(planInsuranceReimport(merged,complete).action,'save');
});
test('월·보험종류·직원·금액·행·버전·지문이 다른 저장 응답은 완료로 보고하지 않는다',()=>{
 const expected=notice([entry('1')],2);
 for(const alter of [(n:InsuranceNotice)=>n.month='2026-10',(n:InsuranceNotice)=>n.version++, (n:InsuranceNotice)=>n.entries[0].employeeId='other',(n:InsuranceNotice)=>{if(n.entries[0].source.type==='health')n.entries[0].source.careBilledTotal++;},(n:InsuranceNotice)=>n.sourceHash='b'.repeat(64),(n:InsuranceNotice)=>n.entries[0].sourceRow='row-9']){
  const changed=structuredClone(expected);alter(changed);assert.throws(()=>assertInsuranceWriteReceipt(expected,changed));
 }
});
