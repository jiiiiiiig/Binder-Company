import assert from "node:assert/strict";
import { test } from "node:test";
import { compareNotices, contributionTotals, originalAvailable, resolveInsurance, resolveEmployeeInsurance, isJoiningMonthUnbilled, splitNoticeAmounts, type InsuranceNotice, type NoticeAmounts } from "../app/hr/insurance.ts";
import { applyRateWon } from "../app/hr/money.ts";

function notice(month: string, total: number, id = "A001"): InsuranceNotice {
  return { id: `health-${month}`, version: 1, month, type: "health", uploadedAt: "2026-10-27T00:00:00Z", sourceHash: "a".repeat(64),
    entries: [{ employeeId: id, employeeName: `테스트 ${id}`, source: { type: "health", healthBilledTotal: total, careBilledTotal: 2000 } }] };
}
test("건강·요양 PDF 금액은 개인 부담 원액이며 회사도 같은 원액을 부담한다", () => {
  const source={type:"health" as const,healthBilledTotal:200001,careBilledTotal:20001},snapshot=structuredClone(source);
  const result = splitNoticeAmounts(source);
  assert.equal(result.amounts.employeeHealth, 200001);
  assert.equal(result.amounts.employerHealth, 200001);
  assert.deepEqual(contributionTotals(result.amounts), { employee: 220002, employer: 220002 });
  assert.equal(result.splitRemainder, 0);assert.deepEqual(source,snapshot,'저장된 PDF 원액을 두 배로 덮어쓰지 않음');
  assert.deepEqual(contributionTotals(splitNoticeAmounts({type:'health',healthBilledTotal:-20001,careBilledTotal:-2001}).amounts),{employee:-22002,employer:-22002},'반환 정산도 부호와 원액 유지');
});
test("공식 구분과 고용 2개 회사 항목, 산재·임금채권 중복 없는 합계", () => {
  const pension = splitNoticeAmounts({ type: "pension", employee: 120000, employer: 120000 });
  assert.deepEqual(contributionTotals(pension.amounts), { employee: 120000, employer: 120000 });
  const employment = splitNoticeAmounts({ type: "employment", employeeUnemployment: 27000, employerUnemployment: 27000, employerSupport: 7500 });
  assert.deepEqual(contributionTotals(employment.amounts), { employee: 27000, employer: 34500 });
  const accident = splitNoticeAmounts({ type: "accident", billedEmployerTotal: 22500, wageClaimIncluded: 2700 });
  assert.equal(accident.amounts.employerAccident, 19800);
  assert.deepEqual(contributionTotals(accident.amounts), { employee: 0, employer: 22500 });
});
test("예측은 직전 고지의 실제 원액 대신 정상1개월을 계산하고 실제 고지는 그대로 유지", () => {
  const notices = [notice("2026-01", 100000), notice("2026-09", 200000)];
  const forecast={basisWon:3000000};
  assert.equal(resolveInsurance(notices, "A001", "2026-08", "health", forecast).status, "forecast");
  notices.push(notice("2026-06", 160000));
  for (const month of ["2026-06", "2026-07", "2026-08"]) {
    const value = resolveInsurance(notices, "A001", month, "health", forecast);
    assert.ok(value.status !== "missing"); assert.equal(value.sourceMonth, "2026-06");
    assert.equal(value.amounts.employerHealth, month==='2026-06'?160000:107850);
  }
  const september = resolveInsurance(notices, "A001", "2026-09", "health");
  assert.ok(september.status === "actual"); assert.equal(september.amounts.employerHealth, 200000);
  const future = resolveInsurance(notices, "A001", "2028-12", "health", forecast);
  assert.ok(future.status === "forecast"); assert.equal(future.sourceMonth, "2026-09");
  assert.equal(future.amounts.employeeHealth,107850,'미래 정상월은 마지막 실제20만원을 복제하지 않음');
});
test("0원, 문서 없음, 직원 누락은 서로 다르고 미래 고지를 과거에 쓰지 않는다", () => {
  assert.equal(resolveInsurance([notice("2026-01", 0)], "A001", "2025-12", "health").status, "missing");
  const zero = resolveInsurance([notice("2026-01", 0)], "A001", "2026-02", "health", {basisWon:3000000});
  assert.ok(zero.status === "forecast"); assert.equal(zero.amounts.employeeHealth, 0);
  const missing = resolveInsurance([notice("2026-01", 100), notice("2026-02", 200, "A002")], "A001", "2026-03", "health");
  assert.equal(missing.status, "missing");
  assert.throws(() => resolveInsurance([notice("2026-01", 100), notice("2026-01", 100)], "A001", "2026-01", "health"));
});
test("교체 비교에는 직원별 이름과 항목별 전후 금액이 나온다", () => {
  const before = notice("2026-01", 100000);
  before.entries.push({ employeeId: "A003", employeeName: "이전 직원", source: { type: "health", healthBilledTotal: 0, careBilledTotal: 0 } });
  const after = notice("2026-01", 120000);
  after.entries.push({ employeeId: "A002", employeeName: "신규 직원", source: { type: "health", healthBilledTotal: 30000, careBilledTotal: 3000 } });
  const diff = compareNotices(before, after);
  assert.equal(diff.find(row => row.employeeId === "A001")?.kind, "changed");
  assert.deepEqual(diff.find(row => row.employeeId === "A001")?.changes[0], { field: "employeeHealth", label: "건강보험 개인", before: 100000, after: 120000 });
  assert.equal(diff.find(row => row.employeeName === "신규 직원")?.kind, "added");
  assert.equal(diff.find(row => row.employeeName === "이전 직원")?.kind, "missing");
  assert.throws(() => compareNotices(before, notice("2026-02", 120000)));
});
test("재접속 후 원본 재선택 필요, 같은 해시만 인정하고 저장금액은 유지", () => {
  const doc = notice("2026-09", 200000);
  assert.equal(originalAvailable(doc, []), false);
  assert.equal(originalAvailable(doc, ["b".repeat(64)]), false);
  assert.equal(originalAvailable(doc, [doc.sourceHash]), true);
  assert.equal(originalAvailable({ sourceHash: "" }, [""]), false);
  assert.equal(resolveInsurance([doc], "A001", "2026-10", "health", {basisWon:3000000}).status, "forecast");
});
test("실제방식은 입력 비율 유지, 1원 미만만 버림", () => {
  assert.equal(applyRateWon(10000000, 32.45), 3245000);
  assert.equal(applyRateWon(7663000, 10.05), 770131);
  assert.equal(applyRateWon(3333333, 33.3333333333), 1111110);
  assert.throws(() => applyRateWon(1000, 101));
  assert.throws(() => splitNoticeAmounts({ type: "pension", employee: NaN, employer: 0 } as NoticeAmounts));
});

test('취득 신고 지연: 정확한 입사월 고지가 있고 직원만 누락된 경우 그달만 미고지0원',()=>{
  const employee={id:'new',name:'신규',joined:'2026-08'},august=notice('2026-08',100000,'existing');
  const snapshot=structuredClone(august),result=resolveEmployeeInsurance([august],employee,'2026-08','health');
  assert.equal(isJoiningMonthUnbilled([august],employee,'2026-08','health'),true);
  assert.ok(result.status==='unbilled');assert.equal(result.sourceMonth,'2026-08');assert.equal(result.noticeId,august.id);
  assert.deepEqual(contributionTotals(result.amounts),{employee:0,employer:0});assert.deepEqual(august,snapshot);
  assert.equal(resolveEmployeeInsurance([],employee,'2026-08','health').status,'missing','문서 자체가 없으면0으로 바꾸지 않음');
  assert.equal(resolveEmployeeInsurance([notice('2026-07',100000,'existing')],employee,'2026-08','health').status,'missing','이전 월 문서 누락으로 입사월0을 추정하지 않음');
  assert.equal(resolveEmployeeInsurance([august],employee,'2026-09','health').status,'missing','미고지0을 다음 달로 예측하지 않음');
  assert.equal(resolveEmployeeInsurance([notice('2026-09',100000,'existing')],employee,'2026-09','health').status,'missing','입사월 이후 누락은0이 아님');
  assert.equal(resolveEmployeeInsurance([august],{id:'new'},'2026-08','health').status,'missing','입사월이 없으면 추정하지 않음');
  assert.throws(()=>resolveEmployeeInsurance([august,{...august,id:'duplicate'}],employee,'2026-08','health'),/중복/);
});

test('취득 신고 지연: 다음달2개월 실제고지는 그대로 두되 그다음 미고지월에 반복하지 않는다',()=>{
  const employee={id:'new',name:'신규',joined:'2026-08'},august=notice('2026-08',100000,'existing'),september=notice('2026-09',400000,'new');
  const notices=[august,september],snapshot=structuredClone(notices);
  const first=resolveEmployeeInsurance(notices,employee,'2026-08','health'),next=resolveEmployeeInsurance(notices,employee,'2026-09','health');
  assert.ok(first.status==='unbilled');assert.equal(first.amounts.employeeHealth,0);
  assert.ok(next.status==='actual');assert.equal(next.amounts.employeeHealth,400000);assert.equal(next.amounts.employerHealth,400000);
  const future=resolveEmployeeInsurance(notices,employee,'2026-10','health',{basisWon:3000000});
  assert.ok(future.status==='forecast');assert.equal(future.amounts.employeeHealth,107850);
  assert.equal(future.amounts.employeeCare,14170);
  assert.deepEqual(notices,snapshot);
  const actualZero=notice('2026-08',0,'new');
  assert.equal(resolveEmployeeInsurance([actualZero],employee,'2026-08','health').status,'actual','명시적0원은 실제 입력으로 유지');
  assert.equal(isJoiningMonthUnbilled([actualZero],employee,'2026-08','health'),false);
});

test('예측 기준이 없으면 실제고지를 복제하거나 누락을0원으로 만들지 않는다',()=>{
  const docs=[notice('2026-09',400000)];
  assert.deepEqual(resolveInsurance(docs,'A001','2026-10','health'),{status:'missing',reason:'forecast-input-required',noticeId:docs[0].id});
  assert.equal(resolveInsurance(docs,'A001','2026-09','health',{basisWon:-1}).status,'actual','실제 고지는 잘못된 예측 기준에도 영향받지 않음');
  assert.equal(resolveInsurance(docs,'A001','2026-10','health',{basisWon:-1}).status,'missing');
  const refund=notice('2026-09',-40000),snapshot=structuredClone(refund);
  const actual=resolveInsurance([refund],'A001','2026-09','health'),future=resolveInsurance([refund],'A001','2026-10','health',{basisWon:3000000});
  assert.ok(actual.status==='actual');assert.equal(actual.amounts.employeeHealth,-40000);
  assert.ok(future.status==='forecast');assert.equal(future.amounts.employeeHealth,107850,'환급 정산을 미래 월에 반복하지 않음');
  assert.deepEqual(refund,snapshot);
  assert.equal(resolveInsurance([],'A001','2026-10','health',{basisWon:3000000}).status,'missing','고지 이력 없는 직원을 임의의 가입자로 만들지 않음');
  assert.equal(resolveInsurance([...docs,notice('2026-10',200000,'OTHER')],'A001','2026-11','health',{basisWon:3000000}).status,'missing','최신 문서 누락을 오래된 직원 행으로 덮지 않음');
});

test('미고지 예측은 급여 기준 변경을 즉시 반영하고 새 실제고지가 오면 그달만 확정액으로 대체',()=>{
  const september=notice('2026-09',400000),docs=[september],original=structuredClone(docs);
  const initial=resolveInsurance(docs,'A001','2026-11','health',{basisWon:3000000});
  const raised=resolveInsurance(docs,'A001','2026-11','health',{basisWon:4000000});
  assert.ok(initial.status==='forecast');assert.equal(initial.amounts.employeeHealth,107850);
  assert.ok(raised.status==='forecast');assert.equal(raised.amounts.employeeHealth,143800);
  assert.deepEqual(docs,original,'예측은 저장 문서를 변경하지 않음');
  const november=notice('2026-11',123456),next=[...docs,november];
  const committed=resolveInsurance(next,'A001','2026-11','health',{basisWon:4000000});
  const december=resolveInsurance(next,'A001','2026-12','health',{basisWon:4000000});
  assert.ok(committed.status==='actual');assert.equal(committed.amounts.employeeHealth,123456);
  assert.ok(december.status==='forecast');assert.equal(december.amounts.employeeHealth,143800);
  assert.equal(december.sourceMonth,'2026-11');
});

test('산재 실제합계0·비영 임금채권 정산은 원액 보존하되 다음월 예측 분해는 둘다0원',()=>{
  const source={type:'accident' as const,billedEmployerTotal:0,wageClaimIncluded:100};
  const doc:InsuranceNotice={id:'zero-total-settlement',version:1,month:'2026-09',type:'accident',uploadedAt:'2026-09-21',sourceHash:'a'.repeat(64),entries:[{employeeId:'A001',employeeName:'테스트',source}]};
  const snapshot=structuredClone(doc);
  const actual=resolveInsurance([doc],'A001','2026-09','accident');
  assert.ok(actual.status==='actual');assert.equal(actual.amounts.employerAccident,-100);assert.equal(actual.amounts.employerWageClaim,100);
  assert.equal(contributionTotals(actual.amounts).employer,0);
  const forecast=resolveInsurance([doc],'A001','2026-10','accident',{basisWon:3000000});
  assert.ok(forecast.status==='forecast');assert.equal(forecast.amounts.employerAccident,0);assert.equal(forecast.amounts.employerWageClaim,0);
  assert.deepEqual(doc,snapshot);
});
