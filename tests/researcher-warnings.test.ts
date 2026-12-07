import test from 'node:test';
import assert from 'node:assert/strict';
import {formatResearcherWarnings} from '../app/hr/researcher-warnings.ts';

const warning=(name:string,month:string,amount=25409)=>`${name} ${month}: 기존 방식 지급액이 보험료 합산 한도액보다 ${amount}원 큽니다. 지급액을 임의로 바꾸지 않았습니다.`;

test('기존 방식 한도 초과 경고는 제목 한 번과 직원별 YYMM 목록으로 표시한다',()=>{
 assert.equal(formatResearcherWarnings([
  warning('김병철','2026-07',666000),warning('김병철','2026-08',666000),
  warning('심재훈','2026-09'),warning('심재훈','2026-10'),warning('심재훈','2027-01',14203),
 ]),'기존 방식 지급액이 보험료 합산 한도액보다 큽니다.\n김병철 2607, 2608\n심재훈 2609, 2610, 2701');
});

test('직원별 월은 연도에 걸쳐 정렬하고 중복을 제거하며 직원 이름의 공백은 유지한다',()=>{
 const warnings=Object.freeze([
  warning('외국인 직원 이름','2027-02'),warning('외국인 직원 이름','2026-12'),
  warning('외국인 직원 이름','2027-01'),warning('외국인 직원 이름','2026-12'),
 ]);
 assert.equal(formatResearcherWarnings(warnings),'기존 방식 지급액이 보험료 합산 한도액보다 큽니다.\n외국인 직원 이름 2612, 2701, 2702');
 assert.equal(warnings.length,4,'화면 표시를 위해 원본 경고 데이터는 수정하지 않는다');
 assert.match(warnings[0],/25409원/);
});

test('알려지지 않은 경고는 임의로 요약하거나 버리지 않고 그대로 남긴다',()=>{
 const unknown='보험료를 확인해주세요.';
 const invalidMonth=warning('직원','2026-13');
 assert.equal(formatResearcherWarnings([unknown,warning('김병철','2026-07'),invalidMonth,unknown]),
  `기존 방식 지급액이 보험료 합산 한도액보다 큽니다.\n김병철 2607\n${unknown}\n${invalidMonth}`);
 assert.equal(formatResearcherWarnings([unknown]),unknown);
});

test('경고가 없으면 불필요한 제목과 줄을 표시하지 않는다',()=>{
 assert.equal(formatResearcherWarnings([]),'');
});
