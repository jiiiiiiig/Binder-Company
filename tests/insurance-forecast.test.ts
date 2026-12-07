import assert from 'node:assert/strict';
import {test} from 'node:test';
import {forecastNoticeAmounts} from '../app/hr/insurance-forecast.ts';
import {contributionTotals,splitNoticeAmounts,type NoticeAmounts} from '../app/hr/insurance.ts';

const positive:Record<string,NoticeAmounts>={
  health:{type:'health',healthBilledTotal:999999,careBilledTotal:999999},
  pension:{type:'pension',employee:999999,employer:999999},
  employment:{type:'employment',employeeUnemployment:999999,employerUnemployment:999999,employerSupport:999999},
  accident:{type:'accident',billedEmployerTotal:999999,wageClaimIncluded:99999},
};
const at=(source:NoticeAmounts,month='2026-10',basisWon=3000000)=>forecastNoticeAmounts(source,month,{basisWon});

test('정상1개월 보험 예측은 실제 고지액 크기·소급·환급에 관계없이 공식산식으로 계산',()=>{
  const originals=structuredClone(positive);
  assert.deepEqual(at(positive.health),{type:'health',healthBilledTotal:107850,careBilledTotal:14170});
  assert.deepEqual(at(positive.pension),{type:'pension',employee:142500,employer:142500});
  assert.deepEqual(at(positive.employment),{type:'employment',employeeUnemployment:27000,employerUnemployment:27000,employerSupport:7500});
  const accident=at(positive.accident)!;
  assert.deepEqual(accident,{type:'accident',billedEmployerTotal:22500,wageClaimIncluded:2700});
  const split=splitNoticeAmounts(accident);
  assert.equal(split.amounts.employerAccident,19800);assert.equal(contributionTotals(split.amounts).employer,22500,'임금채권 포함 총액을 중복 더하지 않음');
  assert.deepEqual(at({type:'health',healthBilledTotal:-10000,careBilledTotal:-1000}),at(positive.health));
  assert.deepEqual(positive,originals,'저장된 최종 고지 원액은 절대 수정하지 않음');
});

test('실제0원 항목은 각각 보존하고 다른 항목의 정상월 계산을 지우지 않는다',()=>{
  assert.deepEqual(at({type:'health',healthBilledTotal:0,careBilledTotal:100}),{type:'health',healthBilledTotal:0,careBilledTotal:14170});
  assert.deepEqual(at({type:'health',healthBilledTotal:100,careBilledTotal:0}),{type:'health',healthBilledTotal:107850,careBilledTotal:0});
  assert.deepEqual(at({type:'pension',employee:0,employer:100}),{type:'pension',employee:0,employer:142500});
  assert.deepEqual(at({type:'employment',employeeUnemployment:0,employerUnemployment:100,employerSupport:0}),{type:'employment',employeeUnemployment:0,employerUnemployment:27000,employerSupport:0});
  assert.deepEqual(at({type:'accident',billedEmployerTotal:100,wageClaimIncluded:0}),{type:'accident',billedEmployerTotal:22500,wageClaimIncluded:0});
  assert.deepEqual(at({type:'accident',billedEmployerTotal:0,wageClaimIncluded:0}),{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0});
  assert.deepEqual(at({type:'accident',billedEmployerTotal:0,wageClaimIncluded:100}),{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0},'합계0 정산의 내부 상계분을 예측의 음수 산재금으로 만들지 않음');
});

test('건강·요양 연도별요율과 상하한·10원미만 절사를 적용한다',()=>{
  assert.deepEqual(at(positive.health,'2024-01'),{type:'health',healthBilledTotal:106350,careBilledTotal:13770});
  assert.deepEqual(at(positive.health,'2025-12'),{type:'health',healthBilledTotal:106350,careBilledTotal:13770});
  assert.deepEqual(at(positive.health,'2026-01',1),{type:'health',healthBilledTotal:10080,careBilledTotal:1320});
  assert.deepEqual(at(positive.health,'2026-01',999999999),{type:'health',healthBilledTotal:4591740,careBilledTotal:603370});
  assert.deepEqual(at(positive.health,'2024-01',999999999),{type:'health',healthBilledTotal:4240710,careBilledTotal:549190});
  assert.deepEqual(at(positive.health,'2025-01',999999999),{type:'health',healthBilledTotal:4504170,careBilledTotal:583310});
  assert.deepEqual(at(positive.health,'2028-12'),at(positive.health),'미확정 미래 건강 요율은 최신확인 요율 가정으로만 예측');
});

test('연금은 기준소득 천원절사·7월 상하한 변경·단계적 요율을 적용한다',()=>{
  assert.deepEqual(at(positive.pension,'2024-01',1),{type:'pension',employee:16650,employer:16650});
  assert.deepEqual(at(positive.pension,'2024-07',1),{type:'pension',employee:17550,employer:17550});
  assert.deepEqual(at(positive.pension,'2025-07',1),{type:'pension',employee:18000,employer:18000});
  assert.deepEqual(at(positive.pension,'2026-07',1),{type:'pension',employee:19470,employer:19470});
  assert.deepEqual(at(positive.pension,'2024-06',999999999),{type:'pension',employee:265500,employer:265500});
  assert.deepEqual(at(positive.pension,'2024-07',999999999),{type:'pension',employee:277650,employer:277650});
  assert.deepEqual(at(positive.pension,'2026-06',999999999),{type:'pension',employee:302570,employer:302570});
  assert.deepEqual(at(positive.pension,'2026-07',999999999),{type:'pension',employee:313020,employer:313020});
  assert.deepEqual(at(positive.pension,'2027-01'),{type:'pension',employee:150000,employer:150000});
  assert.deepEqual(at(positive.pension,'2033-01'),{type:'pension',employee:195000,employer:195000});
  assert.deepEqual(at(positive.pension,'2026-10',3000999),at(positive.pension,'2026-10',3000000));
});

test('잘못된 기준액·확인되지 않은 과거 산재요율은 추정하지 않는다',()=>{
  for(const invalid of [-1,NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER+1])assert.equal(at(positive.health,'2026-10',invalid),null);
  assert.equal(at(positive.health,'2023-12'),null);
  assert.equal(at(positive.accident,'2025-12'),null);
  assert.deepEqual(at({type:'accident',billedEmployerTotal:0,wageClaimIncluded:0},'2025-12'),{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0});
  assert.deepEqual(at({type:'accident',billedEmployerTotal:0,wageClaimIncluded:100},'2025-12'),{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0});
  assert.throws(()=>at(positive.health,'2026-13'),/연월/);
});
