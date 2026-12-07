import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInsuranceLayout,detectInsuranceType,type PdfLayoutPage} from '../app/hr/pdf-layout.ts';

function archived(employee=20000,employer=20000,total=40000):PdfLayoutPage{
 const token=(text:string,x:number,y:number,width=45)=>({text,x,y,width,height:10});
 return {width:600,height:800,text:[token('2024년03월 국민연금 보험료 결정내역서',30,30,450),token('성명',40,120),token('연금보험료(원)',150,120,90),token('근로자기여금(원)',290,120,110),token('사용자부담금(원)',440,120,110),token('예시가',40,160),token(String(total),175,160),token(String(employee),315,160),token(String(employer),465,160)],lines:[...[30,130,280,430,570].map(x=>({x1:x,y1:110,x2:x,y2:190})),...[110,145,190].map(y=>({x1:30,y1:y,x2:570,y2:y}))]};
}
test('archived text pension title/employee heading preserves zero and refund values',()=>{
 for(const values of [[20000,20000,40000],[0,0,0],[-1000,-1000,-2000]]){
  const page=archived(...values as [number,number,number]);assert.equal(detectInsuranceType([page]),'pension');
  const parsed=parseInsuranceLayout([page],'pension');assert.equal(parsed.month,'2024-03');assert.deepEqual(parsed.people[0].source,{type:'pension',employee:values[0],employer:values[1]});
 }
});
test('archived text pension rejects conflicting months, missing columns and inconsistent totals',()=>{
 assert.throws(()=>parseInsuranceLayout([archived(20000,20000,40001)],'pension'));
 const missing=archived();missing.text=missing.text.filter(t=>t.text!=='연금보험료(원)');assert.throws(()=>parseInsuranceLayout([missing],'pension'));
 const conflict=archived();conflict.text.push({text:'2024년04월분',x:30,y:60,width:150,height:10});assert.throws(()=>parseInsuranceLayout([conflict],'pension'));
});
