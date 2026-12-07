import test from 'node:test';
import assert from 'node:assert/strict';
import {researcherFilename} from '../app/hr/researcher-filename.ts';

test('참여연구원 파일명은 과제 별명·연차 시작 연도·한국 오늘 날짜만 사용',()=>{
 const today=new Date('2026-10-29T06:25:40.669Z');
 assert.equal(researcherFilename('마약','2026-01',today),'마약 참여연구원현황표 2026_261029.xlsx');
 assert.equal(researcherFilename('조달','2025-07',today),'조달 참여연구원현황표 2025_261029.xlsx','25.07~26.06 연차는 2025년');
 assert.equal(researcherFilename('조달','2026-07',today),'조달 참여연구원현황표 2026_261029.xlsx','26.07~27.06 연차는 2026년');
});

test('다운로드 날짜는 실행 환경이 아니라 Asia/Seoul 자정과 새해를 따른다',()=>{
 assert.equal(researcherFilename('과제','2026-01',new Date('2026-10-28T14:59:59.999Z')),'과제 참여연구원현황표 2026_261028.xlsx');
 assert.equal(researcherFilename('과제','2026-01',new Date('2026-10-28T15:00:00.000Z')),'과제 참여연구원현황표 2026_261029.xlsx');
 assert.equal(researcherFilename('조달','2025-07',new Date('2026-12-31T15:00:00.000Z')),'조달 참여연구원현황표 2025_270101.xlsx');
});

test('과제 별명은 앞뒤·중복 공백과 파일명 금지문자를 정리하며 입력은 바꾸지 않는다',()=>{
 const alias='  시험 / 과제: A\\B?*"<>|  ',date=new Date('2026-10-29T06:25:40.669Z');
 assert.equal(researcherFilename(alias,'2026-01',date),'시험 _ 과제_ A_B______ 참여연구원현황표 2026_261029.xlsx');
 assert.equal(alias,'  시험 / 과제: A\\B?*"<>|  ');
 assert.equal(researcherFilename('  ','2026-01',date),'과제 참여연구원현황표 2026_261029.xlsx');
 assert.throws(()=>researcherFilename('과제','2026-13',date),/연차 시작 연월/);
 assert.throws(()=>researcherFilename('과제','2026-01',new Date('invalid')),/다운로드 날짜/);
});
