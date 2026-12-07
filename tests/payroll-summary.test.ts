import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateLabor, calculateLaborMonth, summarizePayrollMonth,
  type LaborEmployee, type LaborMonthResult, type LaborProject,
} from "../app/hr/labor-engine.ts";
import type {InsuranceNotice, NoticeAmounts} from "../app/hr/insurance.ts";

const month = "2026-11";
const employee:LaborEmployee = {id:"E1",joined:"2024-01",left:null,salaries:{[month]:3000}};
const project:LaborProject = {id:"P1",start:"2026-01",end:"2026-12",status:"참여중",multiplier:false,
  phases:[{id:"year",start:"2026-01",end:"2026-12"}],
  allocations:[{employeeId:"E1",kind:"현금",rates:{[month]:100}}]};
const sources:NoticeAmounts[] = [
  {type:"health",healthBilledTotal:200000,careBilledTotal:20000},
  {type:"pension",employee:100000,employer:100000},
  {type:"employment",employeeUnemployment:27000,employerUnemployment:27000,employerSupport:7500},
  {type:"accident",billedEmployerTotal:22500,wageClaimIncluded:2700},
];
const notices:InsuranceNotice[] = sources.map(source=>({id:source.type,month,type:source.type,
  version:1,uploadedAt:"2026-11-20T00:00:00Z",sourceHash:"a".repeat(64),
  entries:[{employeeId:employee.id,employeeName:"예제 직원",source}]}));
const calculate=(p:LaborProject,e:LaborEmployee,k:string)=>calculateLaborMonth({
  project:p,employee:e,month:k,asOfDate:"2026-11-20",notices,employment:{hireDate:"2024-01-01"},
});

test("salary cash summary equals actual project labor costs while preserving basic-pay shortfalls",()=>{
  const uplift={...project,id:"uplift",multiplier:true};
  const insured={...project,id:"insured",laborMethod:"actual-insurance" as const};
  const unpaid={...employee,id:"unfunded",salaries:{[month]:2000}};
  const projects=[uplift,insured];
  const expected=aggregateLabor(projects.map(p=>calculate(p,employee,month)));
  const sum=summarizePayrollMonth({employees:[employee,unpaid],projects,month,laborFor:calculate});
  assert.equal(sum.total,5000);
  assert.equal(sum.uncovered,2000);
  assert.equal(sum.cash,6927000);
  assert.equal(sum.cash,expected.cash);
  assert.equal(sum.inkind,0);
});

test("monthly summary honors mixed payments, completed projects, youth rates and excluded months",()=>{
  const completed={...project,id:"completed",status:"수행완료"};
  const mixed={...project,id:"mixed",allocations:[{...project.allocations[0],kind:"MIX" as const,
    monthKinds:{[month]:"현물" as const},rates:{[month]:25}}]};
  const excluded={...project,id:"excluded",allocations:[{...project.allocations[0],excluded:{[month]:true}}]};
  const pending={...project,id:"pending",status:"지원중"};
  const rejected={...project,id:"rejected",status:"탈락"};
  const youth={...project,id:"youth",allocations:[{...project.allocations[0],youthNew:true,rates:{}}]};
  const sum=summarizePayrollMonth({employees:[employee],projects:[completed,mixed,excluded,pending,rejected,youth],month,laborFor:calculate});
  assert.equal(sum.cash,6000000);
  assert.equal(sum.inkind,750000);
  assert.equal(sum.uncovered,0);
  const ended=summarizePayrollMonth({employees:[{...employee,left:month}],projects:[project],month,laborFor:calculate});
  assert.equal(ended.total,0);assert.equal(ended.cash,0);
});

test("one-won results are summed before thousands display and missing costs do not become partial totals",()=>{
  const shares=[{...project,id:"a"},{...project,id:"b"}];
  const amounts=new Map([["a",1234567],["b",2345890]]);
  const laborFor=(p:LaborProject):LaborMonthResult=>({
    kind:"현금",rate:100,amount:amounts.get(p.id)!,executableAmount:null,
    salary:3000000,employerInsurance:0,retirement:null,forecast:true,issues:[],
  });
  const sum=summarizePayrollMonth({employees:[employee],projects:shares,month,laborFor});
  assert.equal(sum.cash,3580457);
  assert.equal(Math.floor(sum.cash!/1000),3580);
  assert.equal(sum.forecast,true);
  const missing=summarizePayrollMonth({employees:[employee],projects:shares,month,
    laborFor:p=>p.id==="b"?{...laborFor(p),amount:null,issues:["보험 자료 확인 필요"]}:laborFor(p)});
  assert.equal(missing.cash,null);assert.equal(missing.inkind,0,'현금 자료 누락이 별도의 현물 합계를 가리지 않음');
  assert.deepEqual(missing.issues,["보험 자료 확인 필요"]);
});
