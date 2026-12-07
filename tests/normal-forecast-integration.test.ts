import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {unzipSync,strFromU8} from 'fflate';
import {calculatePayroll,type EmployeeHrProfile} from '../app/hr/payroll.ts';
import {calculateLaborMonth,aggregateLabor,type LaborProject} from '../app/hr/labor-engine.ts';
import {insuranceForecastForMonth} from '../app/hr/payroll-settings.ts';
import {researcherData} from '../app/hr/researcher-data.ts';
import {researcherWorkbook} from '../app/hr/researcher-xlsx.ts';
import {type NoticeAmounts,type InsuranceNotice} from '../app/hr/insurance.ts';
import {assertTemplateStylesPreserved} from './xlsx-assertions.ts';
Object.assign(globalThis,{DOMParser,XMLSerializer});

const months=['2026-09','2026-10','2026-11','2026-12'];
const employee={id:'new',name:'가상신규직원',joined:'2026-09',left:null,salaries:Object.fromEntries(months.map(m=>[m,3000]))};
const normal:NoticeAmounts[]=[
 {type:'health',healthBilledTotal:100660,careBilledTotal:13220},
 {type:'pension',employee:133000,employer:133000},
 {type:'employment',employeeUnemployment:25200,employerUnemployment:25200,employerSupport:7000},
 {type:'accident',billedEmployerTotal:21000,wageClaimIncluded:2520},
];
const double=normal.map(source=>Object.fromEntries(Object.entries(source).map(([k,v])=>[k,k==='type'?v:(v as number)*2])) as NoticeAmounts);
const docs=(month:string,id:string,sources:NoticeAmounts[]):InsuranceNotice[]=>sources.map(source=>({id:`${month}-${source.type}`,version:1,month,type:source.type,uploadedAt:`${month}-21`,sourceHash:'a'.repeat(64),entries:[{employeeId:id,employeeName:id===employee.id?employee.name:'가상기존직원',source:structuredClone(source)}]}));
const notices=[...docs('2026-09','existing',normal),...docs('2026-10',employee.id,double)];
const profile:EmployeeHrProfile={employeeId:employee.id,version:1,effective:{'2026-01':{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0}}};
const project:LaborProject&{alias:string}={id:'P',alias:'검증과제',start:months[0],end:months[3],status:'참여중',multiplier:false,laborMethod:'actual-insurance',phases:[{id:'one',start:months[0],end:months[3]}],allocations:[{employeeId:employee.id,kind:'MIX',rates:Object.fromEntries(months.map(m=>[m,20])),monthKinds:{'2026-11':'현물'}}]};
const labor=(month:string,other={})=>calculateLaborMonth({project,employee,month,asOfDate:'2026-12-31',notices,employment:profile,...other});
const exportInput={project,phase:{start:months[0],end:months[3],label:'1차년도'},employees:[employee],notices,profiles:[profile],asOfDate:'2026-12-31',final:false};

test('급여→과제→엑셀: 입사월0·다음월2개월고지·이후정상1개월예측이 모두 일치하고 원본은 그대로',()=>{
 const snapshot=JSON.stringify({notices,profile,employee,project});
 const payrolls=months.map(m=>calculatePayroll(employee,m,notices,profile));
 assert.deepEqual(payrolls.map(p=>p.employeeInsurance),[0,544160,272080,272080]);
 assert.deepEqual(payrolls.map(p=>p.employerInsurance),[0,600160,300080,300080]);
 assert.deepEqual(payrolls.map(p=>p.forecast),[false,false,true,true]);
 for(const p of payrolls){assert.equal(p.status,'ready');assert.equal(p.net,p.gross!-p.employeeInsurance!-p.incomeTax!-p.localTax!);}
 const rows=months.map(m=>labor(m));
 assert.deepEqual(rows.map(r=>r.amount),[600000,720032,660016,660016]);
 assert.deepEqual(aggregateLabor(rows),{cash:1980048,inkind:660016,total:2640064,forecast:true,issues:[]});
 const data=researcherData(exportInput),values=data.blocks[0].cells;
 assert.deepEqual(values.map(v=>v[2].cached),[0,600160,300080,300080]);
 assert.equal(values[2][2].formula,'100660+13220+133000+32200+21000');
 assert.equal(values[2][7].cached,660016);assert.equal(values[3][6].cached,660016);
 assert.throws(()=>researcherData({...exportInput,final:true}),/최종본은 확인/);
 const template=readFileSync(new URL('../public/templates/researcher-clean.xlsx',import.meta.url));
 const bytes=researcherWorkbook(template,data),zip=unzipSync(bytes);
 const xml=new DOMParser().parseFromString(strFromU8(zip['xl/worksheets/sheet1.xml']),'application/xml'),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const cell=(ref:string)=>Array.from(xml.getElementsByTagNameNS(ns,'c')).find(c=>c.getAttribute('r')===ref)!;
 const val=(ref:string)=>Number(cell(ref).getElementsByTagNameNS(ns,'v')[0]?.textContent);
 const formula=(ref:string)=>cell(ref).getElementsByTagNameNS(ns,'f')[0]?.textContent;
 assert.equal(formula('H11'),'100660+13220+133000+32200+21000');
 assert.equal(val('H11'),300080);
 // The supplied Excel totals are live formulas, not cached snapshots. Independently
 // reconcile the exact exported monthly inputs and the retained SUM range.
 const monthlySum=(row:number)=>Array.from({length:12},(_,i)=>val(`${String.fromCharCode(70+i)}${row}`)).reduce((sum,value)=>sum+(Number.isNaN(value)?0:value),0);
 assert.match(formula('R15')||'',/SUM\(F15:Q15\)/);assert.match(formula('R16')||'',/SUM\(F16:Q16\)/);
 assert.equal(monthlySum(15),1980048);assert.equal(monthlySum(16),660016);
 assert.equal(formula('C12'),'R15');assert.equal(formula('C14'),'R16');
 assertTemplateStylesPreserved(template,bytes);
 assert.equal(JSON.stringify({notices,profile,employee,project}),snapshot);
});

test('미고지월 예측은 월별 급여와 비과세 변경에 즉시 반응하고 실제고지는 다시 계산하지 않는다',()=>{
 const changed={...profile,effective:{...profile.effective,'2026-11':{mealExempt:200000,childcareExempt:200000,dependents:1,eligibleChildren:0}}};
 assert.deepEqual(insuranceForecastForMonth(3000,'2026-10',changed),{basisWon:2800000});
 assert.deepEqual(insuranceForecastForMonth(3000,'2026-11',changed),{basisWon:2600000});
 const october=calculatePayroll(employee,'2026-10',notices,changed),november=calculatePayroll(employee,'2026-11',notices,changed);
 assert.equal(october.employerInsurance,600160);assert.equal(november.employerInsurance,278650);
 assert.equal(labor('2026-11',{employment:changed}).employerInsurance,november.employerInsurance);
 const raised={...employee,salaries:{...employee.salaries,'2026-11':4000}};
 assert.equal(calculatePayroll(raised,'2026-11',notices,profile).employerInsurance,407260);
 assert.equal(labor('2026-11',{employee:raised}).employerInsurance,407260);
 assert.equal(researcherData({...exportInput,profiles:[changed]}).blocks[0].cells[2][2].cached,278650);
 assert.equal(insuranceForecastForMonth(100,'2026-11',changed),undefined,'비과세초과를정상0원으로감추지않음');
});

test('나중에 정상 실제고지가 등록되면 해당월부터 대체하고 과거2개월고지와 미래독립예측은 보존한다',()=>{
 const replacement=docs('2026-11',employee.id,normal.map(s=>s.type==='health'?{...s,healthBilledTotal:101000,careBilledTotal:13300}:s));
 const newer=[...notices,...replacement];
 assert.equal(calculatePayroll(employee,'2026-10',newer,profile).employerInsurance,600160);
 assert.equal(calculatePayroll(employee,'2026-11',newer,profile).employerInsurance,300500);
 assert.equal(calculatePayroll(employee,'2026-11',newer,profile).forecast,false);
 assert.equal(calculatePayroll(employee,'2026-12',newer,profile).employerInsurance,300080);
 const actualInput={...exportInput,notices:newer,phase:{start:'2026-09',end:'2026-11',label:'1차년도'},final:true};
 assert.doesNotThrow(()=>researcherData(actualInput));
});

test('청년100%·현금현물·기존1배/1.1배 지급액과 합계의 계산기준은 바뀌지 않는다',()=>{
 const youth={...project,allocations:[{...project.allocations[0],youthNew:true,rates:{}}]};
 const row=labor('2026-11',{project:youth});assert.equal(row.rate,100);assert.equal(row.amount,3300080);assert.equal(row.kind,'현물');
 const legacy={...project,laborMethod:'legacy' as const,multiplier:true};
 assert.equal(labor('2026-11',{project:legacy}).amount,660000);
 assert.equal(labor('2026-11',{project:{...legacy,multiplier:false}}).amount,600000);
 const data=researcherData({...exportInput,project:legacy});
 assert.equal(data.blocks[0].cells[2][2].cached,300080);assert.equal(data.blocks[0].cells[2][7].cached,660000);
});
