import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregateLabor, calculateLaborMonth, employeeSalaryCoverage, type LaborEmployee, type LaborProject } from "../app/hr/labor-engine.ts";
import { retirementEligibility } from "../app/hr/retirement.ts";
import { youthProgress } from "../app/hr/youth-obligation.ts";
import { INSURANCE_TYPES, type InsuranceNotice, type NoticeAmounts } from "../app/hr/insurance.ts";
import { monthsInRange } from "../app/timeline.ts";

const employee: LaborEmployee = { id: "A001", joined: "2026-01", left: null, salaries: { "2026-09": 3000, "2027-01": 3000 } };
const project: LaborProject = { id: "P1", start: "2026-07", end: "2027-06", status: "참여중", multiplier: false,
  phases: [{ id: "phase1", start: "2026-07", end: "2027-06" }], allocations: [{ employeeId: "A001", kind: "현금", rates: { "2026-09": 20, "2027-01": 20 } }] };
function notices(month = "2026-09"): InsuranceNotice[] {
  const sources: NoticeAmounts[] = [
    { type: "health", healthBilledTotal: 200000, careBilledTotal: 20000 },
    { type: "pension", employee: 100000, employer: 100000 },
    { type: "employment", employeeUnemployment: 27000, employerUnemployment: 27000, employerSupport: 7500 },
    { type: "accident", billedEmployerTotal: 22500, wageClaimIncluded: 2700 },
  ];
  return INSURANCE_TYPES.map((type, i) => ({ id: type, version: 1, month, type, uploadedAt: "2026-09-21T00:00:00Z", sourceHash: "a".repeat(64),
    entries: [{ employeeId: employee.id, employeeName: "테스트 직원", source: sources[i] }] }));
}
test("청년100%는 저장된0 또는 누락과 관계없이 표·합계·급여충당에 반영", () => {
  const youthProject = { ...project, allocations: [{ ...project.allocations[0], youthNew: true, rates: {} }] };
  const result = calculateLaborMonth({ project: youthProject, employee, month: "2026-09", asOfDate: "2026-09-30" });
  assert.equal(result.rate, 100); assert.equal(result.amount, 3000000);
  assert.deepEqual(employeeSalaryCoverage(employee, [youthProject], "2026-09"), { cash: 3000, inkind: 0, uncovered: 0 });
  assert.equal(aggregateLabor([result]).cash, 3000000);
  assert.equal(calculateLaborMonth({ project: { ...youthProject, allocations: [{ ...youthProject.allocations[0], excluded: { "2026-09": true } }] }, employee, month: "2026-09", asOfDate: "2026-09-30" }).amount, 0);
});
test("기존1.1배15%와 실제보험20%는 각 과제 계산기준으로 독립 계산", () => {
  const actual = calculateLaborMonth({ project: { ...project, laborMethod: "actual-insurance" }, employee, month: "2026-09", asOfDate: "2026-09-30", notices: notices(), employment: { hireDate: "2024-01-01" } });
  assert.equal(actual.employerInsurance, 377000); assert.equal(actual.amount, 725400);
  const legacy = calculateLaborMonth({ project: { ...project, id: "P2", multiplier: true, allocations: [{ ...project.allocations[0], rates: { "2026-09": 15 } }] }, employee, month: "2026-09", asOfDate: "2026-09-30" });
  assert.equal(legacy.amount, 495000);
  assert.equal(aggregateLabor([actual, legacy]).total, 1220400);
});
test("미래월은 정상1개월 보험으로 예측하고 확정 집행액과 구분, 누락은0으로 숨기지않음", () => {
  const future = calculateLaborMonth({ project: { ...project, laborMethod: "actual-insurance" }, employee, month: "2027-01", asOfDate: "2026-10-27", notices: notices(), employment: { hireDate: "2026-01-15" } });
  // 2027 pension 5%; all other not-yet-published limits/rates use the latest confirmed basis.
  assert.equal(future.employerInsurance,307080);assert.equal(future.amount, 711416); assert.equal(future.forecast, true); assert.equal(future.executableAmount, null);
  const missing = calculateLaborMonth({ project: { ...project, laborMethod: "actual-insurance" }, employee, month: "2026-09", asOfDate: "2026-10-27", notices: notices().slice(1) });
  assert.equal(missing.amount, null); assert.equal(aggregateLabor([future, missing]).total, null);
});
test("퇴직충당금 실제1주년부터 현연차 기간을 소급, 미래예측과 확정 분리", () => {
  const base = { enabled: true, hireDate: "2026-01-15", phaseStart: "2026-07", phaseEnd: "2027-06", month: "2026-07", asOfDate: "2027-01-14" };
  assert.equal(retirementEligibility(base).status, "expected");
  assert.equal(retirementEligibility({ ...base, asOfDate: "2027-01-15" }).status, "eligible");
  assert.equal(retirementEligibility({ ...base, month: "2027-01", asOfDate: "2027-01-15" }).executable, true);
  assert.equal(retirementEligibility({ ...base, phaseStart: "2026-01", phaseEnd: "2026-12" }).status, "anniversary-after-phase");
  assert.equal(retirementEligibility({ ...base, lastWorkingDate: "2026-12-31" }).includeInPlan, false);
  assert.equal(retirementEligibility({ ...base, hireDate: undefined }).status, "missing-hire-date");
  assert.throws(() => retirementEligibility({ ...base, hireDate: "2026-02-30" }));
});
test("퇴직1/12는 참여율과 합산 후 최종1원에서만 내림", () => {
  const input = { project: { ...project, laborMethod: "actual-insurance" as const, includeRetirement: true }, employee,
    month: "2027-01", asOfDate: "2027-01-15", employment: { hireDate: "2026-01-15" }, notices: notices("2027-01") };
  const result = calculateLaborMonth(input);
  assert.equal(result.amount, (3000000 + 377000 + 250000) * 0.2);
  assert.equal(result.executableAmount, result.amount);
  const earlier = calculateLaborMonth({ ...input, asOfDate: "2027-01-14" });
  assert.equal(earlier.amount, result.amount); assert.equal(earlier.executableAmount, 675400);
});

test("퇴직 체크 없이 3월 실제1주년에 같은 연차1월분 소급, 1.1배 지급액은 유지", () => {
  const person = { ...employee, joined: "2025-03", salaries: { "2026-01": 3000 } };
  const p = { ...project, start: "2026-01", end: "2026-12", includeRetirement: false,
    phases: [{ start: "2026-01", end: "2026-12" }],
    allocations: [{ employeeId: employee.id, kind: "현금" as const, rates: { "2026-01": 20 } }] };
  const input = { employee: person, month: "2026-01", notices: notices("2026-01"), employment: { hireDate: "2025-03-15" } };
  const before = calculateLaborMonth({ ...input, project: { ...p, laborMethod: "actual-insurance" }, asOfDate: "2026-03-14" });
  const after = calculateLaborMonth({ ...input, project: { ...p, laborMethod: "actual-insurance" }, asOfDate: "2026-03-15" });
  assert.equal(before.amount, 725400); assert.equal(before.executableAmount, 675400);
  assert.equal(before.retirement?.executable, false); assert.equal(before.forecast, true);
  assert.equal(after.amount, 725400); assert.equal(after.executableAmount, 725400);
  assert.equal(after.retirement?.executable, true); assert.equal(after.forecast, false);
  for (const asOfDate of ["2026-03-14", "2026-03-15"]) {
    const uplift = calculateLaborMonth({ ...input, project: { ...p, multiplier: true }, asOfDate });
    assert.equal(uplift.amount, 660000); assert.equal(uplift.executableAmount, 660000);
    assert.equal(uplift.retirement?.executable, asOfDate === "2026-03-15");
  }
  const single = calculateLaborMonth({ ...input, employment: undefined, project: p, asOfDate: "2026-03-15" });
  assert.equal(single.amount, 600000); assert.equal(single.retirement?.status, "disabled"); assert.deepEqual(single.issues, []);
  const unknown = calculateLaborMonth({ ...input, employment: undefined, project: { ...p, laborMethod: "actual-insurance" }, asOfDate: "2026-03-15" });
  assert.equal(unknown.amount, 725400); assert.deepEqual(unknown.issues, []);
  assert.equal(unknown.executableAmount,675400,'입사 월만 아는 1주년 달에는 정확한 날짜를 지어내지 않음');
  const nextMonth=calculateLaborMonth({...input,employment:undefined,project:{...p,laborMethod:'actual-insurance'},asOfDate:'2026-04-01'});
  assert.equal(nextMonth.executableAmount,725400,'1주년 달이 지난 뒤 같은 연차의 1월분 소급');
  const upliftUnknown = calculateLaborMonth({ ...input, employment: undefined, project: { ...p, multiplier: true }, asOfDate: "2026-03-15" });
  assert.equal(upliftUnknown.amount, 660000); assert.deepEqual(upliftUnknown.issues, []);
});

test("1주년 전 끝난 연차는 이후에도 퇴직급여를 소급하지 않음", () => {
  const p = { ...project, start: "2025-07", end: "2026-06", laborMethod: "actual-insurance" as const,
    phases: [{ start: "2025-07", end: "2025-12" }, { start: "2026-01", end: "2026-06" }],
    allocations: [{ employeeId: employee.id, kind: "현금" as const, rates: { "2025-09": 20 } }] };
  const result = calculateLaborMonth({ project: p, employee: { ...employee, joined: "2025-03", salaries: { "2025-09": 3000 } },
    month: "2025-09", asOfDate: "2026-03-15", employment: { hireDate: "2025-03-15" }, notices: notices("2025-09") });
  assert.equal(result.retirement?.status, "anniversary-after-phase");
  assert.equal(result.amount, 675400); assert.equal(result.executableAmount, 675400);
});
test("MIX 현금현물 합계, 미참여/퇴사/지원중 배제", () => {
  const mixed = { ...project, allocations: [{ ...project.allocations[0], kind: "MIX" as const, monthKinds: { "2026-09": "현물" as const }, youthNew: true }] };
  const result = calculateLaborMonth({ project: mixed, employee, month: "2026-09", asOfDate: "2026-09-30" });
  assert.equal(aggregateLabor([result]).inkind, 3000000);
  assert.equal(calculateLaborMonth({ project: mixed, employee: { ...employee, left: "2026-09" }, month: "2026-09", asOfDate: "2026-09-30" }).amount, 0);
  assert.equal(employeeSalaryCoverage(employee, [{ ...mixed, status: "지원중" }], "2026-09").uncovered, 3000);
});
test("청년 자리별7+7개월=1자리, 다른자리10개월은 미충족, 다른과제 중복 불인정", () => {
  const employees = ["A001", "A002", "A003"].map(id => ({ ...employee, id }));
  const p = { ...project, start: "2026-01", end: "2027-02", youthRequired: 2,
    phases: [{ start: "2026-01", end: "2027-02" }],
    allocations: employees.map(e => ({ employeeId: e.id, kind: "현금" as const, youthNew: true, rates: {} })),
    youthSlots: [
      { id: "slot1", assignments: [{ employeeId: "A001", start: "2026-01", end: "2026-07" }, { employeeId: "A002", start: "2026-08", end: "2027-02" }] },
      { id: "slot2", assignments: [{ employeeId: "A003", start: "2026-01", end: "2026-10" }] },
    ] };
  const progress = youthProgress(p, employees, [p], "2027-02");
  assert.equal(progress.fulfilled, 1); assert.equal(progress.remaining, 1); assert.equal(progress.slots[1].recognized.length, 10);
  const conflicting = { ...p, id: "P2", allocations: [p.allocations[0]], youthSlots: [] };
  assert.ok(youthProgress(p, employees, [p, conflicting], "2027-02").slots[0].conflicts.length > 0);
  assert.equal(youthProgress(p, employees, [p], "2026-01").fulfilled, 0);
});
test("연차 직원합=월별합=현금현물합, 동적 인원추가도 포함", () => {
  const monthKeys = monthsInRange("2026-07", "2027-06");
  const people = Array.from({ length: 16 }, (_, i) => ({ ...employee, id: `T${i}`, salaries: Object.fromEntries(monthKeys.map(k => [k, 3000 + i])) }));
  const p = { ...project, allocations: people.map(e => ({ employeeId: e.id, kind: "현금" as const, rates: Object.fromEntries(monthKeys.map(k => [k, 20])) })) };
  const rows = people.map(e => monthKeys.map(month => calculateLaborMonth({ project: p, employee: e, month, asOfDate: "2027-06-30" })));
  const personTotal = rows.reduce((sum, row) => sum + aggregateLabor(row).total!, 0);
  const monthlyTotal = monthKeys.reduce((sum, _, i) => sum + aggregateLabor(rows.map(row => row[i])).total!, 0);
  assert.equal(personTotal, monthlyTotal);
  assert.equal(aggregateLabor(rows.flat()).cash, personTotal);
});

test('과제 인건비: 입사월 미고지는 보험0원, 다음월2개월 실고지액은 그대로 계산',()=>{
  const person={...employee,joined:'2026-09',salaries:{'2026-09':3000,'2026-10':3000}};
  const p={...project,laborMethod:'actual-insurance' as const,start:'2026-09',end:'2026-10',phases:[{start:'2026-09',end:'2026-10'}],allocations:[{employeeId:employee.id,kind:'현금' as const,rates:{'2026-09':20,'2026-10':20}}]};
  const firstDocs=notices().map(doc=>({...doc,entries:doc.entries.map(entry=>({...entry,employeeId:'existing'}))}));
  const first=calculateLaborMonth({project:p,employee:person,month:'2026-09',asOfDate:'2026-10-31',notices:firstDocs});
  assert.equal(first.employerInsurance,0);assert.equal(first.amount,600000);assert.equal(first.executableAmount,600000);assert.deepEqual(first.issues,[]);
  const nextDocs=notices('2026-10').map(doc=>({...doc,id:`next-${doc.id}`,entries:doc.entries.map(entry=>({...entry,source:Object.fromEntries(Object.entries(entry.source).map(([key,value])=>[key,key==='type'?value:(value as number)*2])) as NoticeAmounts}))}));
  const next=calculateLaborMonth({project:p,employee:person,month:'2026-10',asOfDate:'2026-10-31',notices:[...firstDocs,...nextDocs]});
  assert.equal(next.employerInsurance,754000);assert.equal(next.amount,750800);assert.equal(aggregateLabor([first,next]).total,1350800);
});
