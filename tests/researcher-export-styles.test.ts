import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DOMParser,XMLSerializer,type Node as XmlNode,type Element as XmlElement,type Document as XmlDocument} from '@xmldom/xmldom';
import {unzipSync,strFromU8} from 'fflate';
import {researcherData} from '../app/hr/researcher-data.ts';
import {researcherWorkbook} from '../app/hr/researcher-xlsx.ts';
import type {InsuranceNotice,NoticeAmounts} from '../app/hr/insurance.ts';

Object.assign(globalThis,{DOMParser,XMLSerializer});
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const template=readFileSync(new URL('../public/templates/researcher-clean.xlsx',import.meta.url));
const sources:NoticeAmounts[]=[
 {type:'health',healthBilledTotal:200000,careBilledTotal:20000},
 {type:'pension',employee:135000,employer:135000},
 {type:'employment',employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},
 {type:'accident',billedEmployerTotal:10000,wageClaimIncluded:1000},
];
function fixture():Parameters<typeof researcherData>[0]{
 const months=['2026-09','2026-10','2026-11'];
 const employee={id:'export-qa',name:'양식검증직원',joined:'2024-01',left:null,salaries:Object.fromEntries(months.map(month=>[month,3000]))};
 const phase={id:'one',start:months[0],end:months[2],label:'1차년도'};
 const notices:InsuranceNotice[]=sources.map(source=>({id:source.type,type:source.type,month:months[0],version:1,uploadedAt:'2026-09-21',sourceHash:'a'.repeat(64),entries:[{employeeId:employee.id,employeeName:employee.name,source}]}));
 return {project:{id:'export',alias:'양식검증과제',start:phase.start,end:phase.end,status:'참여중',multiplier:false,laborMethod:'actual-insurance',phases:[phase],allocations:[{employeeId:employee.id,kind:'현금',rates:Object.fromEntries(months.map(month=>[month,0])),excluded:{'2026-10':true}}]},phase,employees:[employee],notices,profiles:[{employeeId:employee.id,version:1,hireDate:'2024-01-01',effective:{'2026-01':{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0}}}],asOfDate:'2026-10-29',final:false};
}
function workbook(bytes:Uint8Array){
 const files=unzipSync(bytes),parse=(path:string)=>new DOMParser().parseFromString(strFromU8(files[path]),'application/xml');
 const sheet=parse('xl/worksheets/sheet1.xml'),styles=parse('xl/styles.xml');
 const all=(node:XmlNode,name:string)=>Array.from((node as XmlDocument|XmlElement).getElementsByTagNameNS(ns,name));
 const cell=(ref:string)=>all(sheet,'c').find(c=>c.getAttribute('r')===ref)!;
 const xfs=all(styles,'cellXfs')[0],fills=all(styles,'fills')[0];
 const elements=(node:XmlNode)=>Array.from(node.childNodes).filter(n=>n.nodeType===1) as XmlElement[];
 const style=(ref:string)=>elements(xfs)[Number(cell(ref).getAttribute('s')||0)];
 const fill=(ref:string)=>all(elements(fills)[Number(style(ref).getAttribute('fillId')||0)],'fgColor')[0]?.getAttribute('rgb');
 const value=(ref:string)=>all(cell(ref),'v')[0]?.textContent;
 const formula=(ref:string)=>all(cell(ref),'f')[0]?.textContent;
 return {files,sheet,styles,all,elements,cell,style,fill,value,formula,xfs};
}
function descriptor(node:XmlElement,withoutFill=false):unknown{
 const attributes=Array.from(node.attributes).filter(a=>!a.name.startsWith('xmlns')&&(!withoutFill||!['fillId','applyFill'].includes(a.name))).map(a=>[a.name,a.value]).sort((a,b)=>a[0].localeCompare(b[0]));
 return {name:node.localName,attributes,children:Array.from(node.childNodes).filter(n=>n.nodeType===1).map(n=>descriptor(n as XmlElement)),text:Array.from(node.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join('')};
}

test('기본양식 출력: 확정 초록·예측 흰색·미참여 회색 빈칸과 참여 0% 값 구분',()=>{
 const input=fixture(),snapshot=JSON.stringify(input),data=researcherData(input),out=workbook(researcherWorkbook(template,data));
 assert.equal(data.blocks.length,1,'전 기간 0%인 참여 직원도 출력');
 assert.equal(out.cell('A9').textContent,'양식검증직원');
 for(let row=9;row<=16;row++){
  assert.equal(out.fill(`F${row}`),'FFE2F0D9',`실제 확인 9월 ${row}`);
  assert.equal(out.fill(`G${row}`),'FFE7E6E6',`제외 10월 ${row}`);
  assert.equal(out.value(`G${row}`),undefined);assert.equal(out.formula(`G${row}`),undefined);
  assert.equal(out.fill(`H${row}`),'FFFFFFFF',`미래 예측 11월 ${row}`);
  for(const col of ['I','J','K','L','M','N','O','P','Q']){
   assert.equal(out.fill(`${col}${row}`),'FFE7E6E6','선택 연차 밖 빈 월은 미참여');
   assert.equal(out.value(`${col}${row}`),undefined);assert.equal(out.formula(`${col}${row}`),undefined);
  }
 }
 assert.equal(out.value('F9'),'3000000');assert.ok(Number(out.value('F10'))>0);
 assert.equal(out.formula('F11'),'200000+20000+135000+12000+10000');assert.equal(out.value('F11'),'377000');
 assert.equal(out.formula('F12'),'F9/12');assert.equal(out.value('F12'),'250000');
 for(const ref of ['F13','F14','F15','F16']){assert.equal(out.value(ref),'0');assert.equal(out.formula(ref),undefined);}
 assert.match(out.formula('R15')||'',/SUM\(F15:Q15\)/);assert.match(out.formula('R16')||'',/SUM\(F16:Q16\)/);
 assert.equal(out.formula('C12'),'R15');assert.equal(out.formula('C14'),'R16');
 assert.equal(out.formula('F41'),'IF(OR(F15="확인 필요"),"확인 필요",SUM(F15))');
 assert.equal(out.formula('F42'),'IF(OR(F16="확인 필요"),"확인 필요",SUM(F16))');
 assert.equal(JSON.stringify(input),snapshot,'데이터/참여율/보험 입력을 변경하지 않음');
});

test('기본양식 출력: 누락은 흰색 확인 필요이며 실제 0원과 혼동하지 않음',()=>{
 const input=fixture();input.notices=[];
 const out=workbook(researcherWorkbook(template,researcherData(input)));
 assert.equal(out.fill('F9'),'FFE2F0D9');
 for(const ref of ['F10','F11']){assert.equal(out.fill(ref),'FFFFFFFF');assert.equal(out.cell(ref).textContent,'확인 필요');}
 for(const ref of ['F13','F14','F15','F16']){assert.equal(out.value(ref),'0');assert.equal(out.fill(ref),'FFE2F0D9');}
 const actualZero=fixture();actualZero.notices=actualZero.notices.map(notice=>({...notice,entries:notice.entries.map(entry=>({...entry,source:Object.fromEntries(Object.entries(entry.source).map(([key,value])=>[key,key==='type'?value:0])) as NoticeAmounts}))}));
 const zero=workbook(researcherWorkbook(template,researcherData(actualZero)));
 assert.equal(zero.value('F11'),'0');assert.equal(zero.formula('F11'),'0+0+0+0+0');assert.equal(zero.fill('F11'),'FFE2F0D9');
});

test('기본양식 출력: 실제 날짜+두 자리 연도, 기존 스타일은 불변이고 상태별 배경만 복제',()=>{
 const original=workbook(template),out=workbook(researcherWorkbook(template,researcherData(fixture())));
 assert.equal(out.value('F8'),String(Date.UTC(2026,8,1)/86400000+25569));
 assert.equal(out.cell('F8').getAttribute('t'),null);
 const numFmtId=out.style('F8').getAttribute('numFmtId');
 const numFmt=out.all(out.styles,'numFmt').find(el=>el.getAttribute('numFmtId')===numFmtId);
 assert.match(numFmt?.getAttribute('formatCode')||'', /yy.*년.*m.*월/);
 assert.equal(out.cell('I8').textContent,'','선택 연차보다 긴 달 제목은 없음');
 const base=original.elements(original.xfs),current=out.elements(out.xfs);
 assert.ok(current.length>base.length);
 base.forEach((xf,index)=>assert.deepEqual(descriptor(current[index]),descriptor(xf),`기본 XF ${index} 불변`));
 for(const node of current.slice(base.length))assert.ok(base.some(xf=>JSON.stringify(descriptor(xf,true))===JSON.stringify(descriptor(node,true))),'새 XF는 배경 속성만 다름');
 for(const name of ['fonts','borders','numFmts','cellStyleXfs'])assert.deepEqual(descriptor(out.all(out.styles,name)[0]),descriptor(original.all(original.styles,name)[0]),`${name} 유지`);
 for(let row=9;row<=16;row++)for(const col of ['F','G','H']){
  const xf=out.style(`${col}${row}`),fontId=Number(xf.getAttribute('fontId')||0),fonts=out.elements(out.all(out.styles,'fonts')[0]);
  const color=out.all(fonts[fontId],'color')[0];
  assert.ok(!color?.getAttribute('rgb')||['FF000000','00000000'].includes(color.getAttribute('rgb')!),`검정 본문 글씨 ${col}${row}`);
  assert.ok(['FFE2F0D9','FFFFFFFF','FFE7E6E6'].includes(out.fill(`${col}${row}`)!),'노란색/파랑/빨강 상태 배경 없음');
 }
 const geometry=(w:ReturnType<typeof workbook>,name:string)=>w.all(w.sheet,name).map(node=>descriptor(node));
 assert.deepEqual(geometry(out,'cols'),geometry(original,'cols'),'열 폭 유지');
 assert.deepEqual(geometry(out,'mergeCells'),geometry(original,'mergeCells'),'병합 유지');
 assert.deepEqual(out.all(out.sheet,'row').map(row=>[row.getAttribute('r'),row.getAttribute('ht'),row.getAttribute('customHeight')]),original.all(original.sheet,'row').map(row=>[row.getAttribute('r'),row.getAttribute('ht'),row.getAttribute('customHeight')]),'행 높이 유지');
});
