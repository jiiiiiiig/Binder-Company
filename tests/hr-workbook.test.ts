import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {unzipSync,strFromU8} from 'fflate';
import {researcherData} from '../app/hr/researcher-data.ts';
import {researcherWorkbook} from '../app/hr/researcher-xlsx.ts';
import type {InsuranceNotice,NoticeAmounts} from '../app/hr/insurance.ts';
import {assertTemplateStylesPreserved} from './xlsx-assertions.ts';
Object.assign(globalThis,{DOMParser,XMLSerializer});
const source:NoticeAmounts[]=[{type:'health',healthBilledTotal:200000,careBilledTotal:20000},{type:'pension',employee:135000,employer:135000},{type:'employment',employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},{type:'accident',billedEmployerTotal:10000,wageClaimIncluded:1000}];
function fixture(){
 const employees=Array.from({length:16},(_,i)=>({id:`QA${i}`,name:`검증인력${i+1}`,joined:'2024-01',left:null,salaries:{'2026-09':3000}}));
 const project={id:'QA',alias:'가상 검증 과제',start:'2026-09',end:'2026-09',status:'참여중',multiplier:false,laborMethod:'actual-insurance' as const,includeRetirement:true,phases:[{start:'2026-09',end:'2026-09'}],allocations:employees.map(e=>({employeeId:e.id,kind:'현금' as const,rates:{'2026-09':20}}))};
 const notices:InsuranceNotice[]=source.map(s=>({id:s.type,type:s.type,month:'2026-09',version:1,uploadedAt:'2026-09-21',sourceHash:'a'.repeat(64),entries:employees.map(e=>({employeeId:e.id,employeeName:e.name,source:s}))}));
 const profiles=employees.map(e=>({employeeId:e.id,version:1,hireDate:'2024-01-01',effective:{'2026-01':{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0}}}));
 return {project,phase:{start:'2026-09',end:'2026-09',label:'1차년도'},employees,notices,profiles,asOfDate:'2026-10-27',final:true};
}
test('배포 양식: 원본 인명·금액·캐시·미사용 공유문자열·개인 메타데이터를 포함하지 않음',()=>{
 const files=unzipSync(readFileSync(new URL('../public/templates/researcher-clean.xlsx',import.meta.url)));
 assert.equal(Object.keys(files).filter(name=>/^xl\/worksheets\/sheet\d+\.xml$/.test(name)).length,1);
 assert.ok(!Object.keys(files).some(name=>/comments|drawing|media|vml|printerSettings|calcChain|externalLink|docProps/i.test(name)));
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',parse=(path:string)=>new DOMParser().parseFromString(strFromU8(files[path]),'application/xml');
 const sheet=parse('xl/worksheets/sheet1.xml'),cells=Array.from(sheet.getElementsByTagNameNS(ns,'c')),used=new Set<number>();
 assert.equal(sheet.getElementsByTagNameNS(ns,'f').length,0);
 for(const cell of cells){
  const ref=cell.getAttribute('r')!,row=Number(ref.match(/\d+/)![0]),col=ref.replace(/\d+/,''),v=cell.getElementsByTagNameNS(ns,'v')[0];
  const allowed=row<=8||(row<=40&&(col==='E'||col==='C'&&[2,4].includes((row-9)%8)))||(row>=41&&['A','D','E'].includes(col));
  if(!allowed)assert.equal(cell.textContent,'',`양식 입력칸 ${ref}는 비어 있어야 함`);
  if(v)assert.ok(['s','str'].includes(cell.getAttribute('t')||''),`금액/캐시 잔존 ${ref}`);
  if(cell.getAttribute('t')==='s')used.add(Number(v?.textContent));
 }
 assert.equal(used.size,parse('xl/sharedStrings.xml').getElementsByTagNameNS(ns,'si').length,'미사용 문자열 없음');
});

test('엑셀: 16명 동적 블록·전체 합계·보험5항 수식·R열 예산 연결·서식 유지',()=>{
 const data=researcherData(fixture()),template=readFileSync(new URL('../public/templates/researcher-clean.xlsx',import.meta.url)),bytes=researcherWorkbook(template,data);
 const entries=unzipSync(bytes),doc=new DOMParser().parseFromString(strFromU8(entries['xl/worksheets/sheet1.xml']),'application/xml');
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',cells=Array.from(doc.getElementsByTagNameNS(ns,'c'));
 const cell=(ref:string)=>cells.find(c=>c.getAttribute('r')===ref)!,formula=(ref:string)=>cell(ref).getElementsByTagNameNS(ns,'f')[0]?.textContent;
 assert.equal(data.blocks.length,16);
 assert.equal(formula('F11'),'200000+20000+135000+12000+10000');
 assert.equal(formula('F12'),'F9/12');
 assert.equal(formula('F14'),'ROUNDDOWN((F9+F11+F12)*F13,0)');
 assert.equal(formula('C12'),'R15');assert.equal(formula('C14'),'R16');
 assert.ok(formula('F137')?.includes('F135')); // last person's cash, not just original thirteen
 assert.ok(formula('F138')?.includes('F136'));
 assert.ok(formula('R137')?.includes('SUM(F137:Q137)'));
 assert.equal(cell('A129').textContent,'검증인력16');
 assert.equal(cell('F131').getAttribute('s'),cell('F11').getAttribute('s'));
 assert.equal(cell('F7').textContent,data.title);
 assertTemplateStylesPreserved(template,bytes);
 mkdirSync('tmp/hr-workbook-qa',{recursive:true});writeFileSync('tmp/hr-workbook-qa/actual-16.xlsx',bytes);
});
test('엑셀: 미입력 최종본 차단, 검토본은 확인 필요 표시, 보험·퇴직 예상 차단',()=>{
 const input=fixture();assert.throws(()=>researcherData({...input,notices:[]}),/최종본은 확인/);
 const draft=researcherData({...input,notices:[],final:false});assert.equal(draft.blocks[0].cells[0][5].value,'확인 필요');
 assert.throws(()=>researcherData({...input,asOfDate:'2026-08-31'}),/최종본은 확인/);
 assert.throws(()=>researcherData({...input,phase:{...input.phase,end:'2027-12'}}),/최대 12개월/);
});

test('엑셀: RCMS는 집행 체크와 무관한 참여율 전액, 현금·현물 R열과 연결',()=>{
 const input=fixture();
 const make=(checked:boolean)=>{
  const phases=[{...input.project.phases[0],laborChecks:{'2026-09':{cash:checked,inkind:checked}}}];
  return researcherData({...input,phase:{...input.phase},project:{...input.project,phases,
   allocations:input.project.allocations.map((a,i)=>({...a,kind:i%2?'현물' as const:'현금' as const}))}});
 };
 const unchecked=make(false),checked=make(true);
 assert.deepEqual(unchecked,checked);
 assert.equal(unchecked.blocks[0].cells[0][6].cached,725400);
 assert.equal(unchecked.blocks[0].cells[0][7].value,0);
 assert.equal(unchecked.blocks[1].cells[0][7].cached,725400);
 assert.equal(unchecked.blocks[1].cells[0][6].value,0);
});

test('엑셀: 1배·1.1배 한도액과 지급액 분리, 원래 한도액 설명 유지',()=>{
 const input=fixture();
 const single=researcherData({...input,project:{...input.project,laborMethod:'legacy',multiplier:false}});
 assert.equal(single.blocks[0].cells[0][2].cached,377000);
 assert.equal(single.blocks[0].cells[0][5].formula,'ROUNDDOWN({gross}*{rate},0)');
 assert.equal(single.blocks[0].cells[0][3].value,0);
 assert.equal(single.blocks[0].cells[0][5].cached,600000);
 const uplift=researcherData({...input,project:{...input.project,laborMethod:'legacy',multiplier:true}});
 assert.equal(uplift.blocks[0].cells[0][2].cached,377000);
 assert.equal(uplift.blocks[0].cells[0][3].cached,250000);
 assert.equal(uplift.blocks[0].cells[0][3].formula,'{gross}/12');
 assert.equal(uplift.blocks[0].cells[0][5].cached,725400);
 assert.equal(uplift.blocks[0].cells[0][5].formula,'ROUNDDOWN(({gross}+{insurance}+{retirement})*{rate},0)');
 assert.equal(uplift.blocks[0].cells[0][6].cached,660000);
 assert.equal(uplift.blocks[0].cells[0][6].formula,'ROUNDDOWN({gross}*1.1*{rate},-3)');
 assert.deepEqual(uplift.warnings,[]);
 const notEligible=researcherData({...input,project:{...input.project,laborMethod:'legacy',multiplier:true},profiles:input.profiles.map(p=>({...p,hireDate:'2026-01-01'}))});
 assert.equal(notEligible.blocks[0].cells[0][3].value,0);
 assert.equal(notEligible.blocks[0].cells[0][5].cached,675400);
 assert.equal(notEligible.blocks[0].cells[0][6].cached,660000);
 assert.deepEqual(notEligible.warnings,[]);
 const noInsurance=input.notices.map(notice=>({...notice,entries:notice.entries.map(entry=>({...entry,source:Object.fromEntries(Object.entries(entry.source).map(([key,value])=>[key,key==='type'?value:0])) as NoticeAmounts}))}));
 const lowerLimit=researcherData({...input,project:{...input.project,laborMethod:'legacy',multiplier:true},profiles:input.profiles.map(p=>({...p,hireDate:'2026-01-01'})),notices:noInsurance});
 assert.match(lowerLimit.warnings[0],/60000원/,'보험·퇴직이 없는 한도보다1.1배 지급액이 높으면 경고 유지');
 const template=readFileSync(new URL('../public/templates/researcher-clean.xlsx',import.meta.url));
 const cell=(bytes:Uint8Array,ref:string)=>Array.from(new DOMParser().parseFromString(strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']),'application/xml').getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','c')).find(c=>c.getAttribute('r')===ref)!;
 assert.equal(cell(researcherWorkbook(template,uplift),'E14').textContent,cell(template,'E14').textContent);
 const output=researcherWorkbook(template,uplift),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 assert.equal(cell(output,'F12').getElementsByTagNameNS(ns,'f')[0].textContent,'F9/12');
 assert.equal(cell(output,'F12').getElementsByTagNameNS(ns,'v')[0].textContent,'250000');
 assert.equal(cell(output,'F14').getElementsByTagNameNS(ns,'f')[0].textContent,'ROUNDDOWN((F9+F11+F12)*F13,0)');
 assert.equal(cell(output,'F14').getElementsByTagNameNS(ns,'v')[0].textContent,'725400');
 assert.equal(cell(output,'F15').getElementsByTagNameNS(ns,'v')[0].textContent,'660000');
});
