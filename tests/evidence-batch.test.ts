import assert from 'node:assert/strict';
import {test} from 'node:test';
import {unzipSync} from 'fflate';
import {INSURANCE_TYPES,type InsuranceType} from '../app/hr/insurance.ts';
import {evidenceBatchZip,evidenceArchiveName,type MonthlyEvidence} from '../app/hr/evidence-zip.ts';
import {normalizeEvidenceMonths,evidenceMonthsInRange,generateEvidenceBatch} from '../app/hr/evidence-batch.ts';
const pdf=(key:string)=>new TextEncoder().encode(`%PDF-${key}`);
const monthly=(month:string):MonthlyEvidence=>({month,results:INSURANCE_TYPES.map(type=>({type,bytes:pdf(`${month}-${type}`)}))});

test('일괄 증빙은 선택한 6개월의 PDF24개만 월폴더·요청 파일명으로 포함',()=>{
 const input=['2026-06','2026-01','2026-03','2026-02','2026-05','2026-04'].map(monthly),snapshot=input.map(item=>item.results.map(result=>[...result.bytes]));
 const files=unzipSync(evidenceBatchZip(input));assert.equal(Object.keys(files).length,24);
 for(let month=1;month<=6;month++)for(const label of ['건강','고용','연금','산재'])assert.ok(files[`${month}월/${label} 26${String(month).padStart(2,'0')}.pdf`]);
 assert.ok(Object.keys(files).every(path=>/^\d+월\/(건강|고용|연금|산재) \d{4}\.pdf$/.test(path)));
 assert.deepEqual(files['1월/건강 2601.pdf'],pdf('2026-01-health'));
 assert.deepEqual(input.map(item=>item.results.map(result=>[...result.bytes])),snapshot,'입력 원본 bytes는 변경하지 않음');
 assert.equal(evidenceArchiveName('마약'),'마약 4대보험고지내역 마스킹.zip');
 assert.equal(evidenceArchiveName('../과제: A'),'.._과제_ A 4대보험고지내역 마스킹.zip');
});

test('1~12월 전체는 PDF48개, 서로 다른 연도의 같은 월도 충돌하지 않는다',()=>{
 const files=unzipSync(evidenceBatchZip(Array.from({length:12},(_,index)=>monthly(`2026-${String(index+1).padStart(2,'0')}`))));
 assert.equal(Object.keys(files).length,48);assert.ok(files['12월/산재 2612.pdf']);
 assert.ok(!Object.keys(files).some(path=>/json|원본|\.\.|\\/.test(path)));
 const cross=unzipSync(evidenceBatchZip([monthly('2026-01'),monthly('2025-01')]));
 assert.equal(Object.keys(cross).length,8);assert.ok(cross['2025년/1월/건강 2501.pdf']);assert.ok(cross['2026년/1월/건강 2601.pdf']);
});

test('월과 보험종류는 명시적으로 검증하며 누락·중복·경로 문자열을 거절한다',()=>{
 assert.throws(()=>evidenceBatchZip([]),/월을 선택/);
 assert.throws(()=>evidenceBatchZip([monthly('../2026-01')]),/증빙 월/);
 assert.throws(()=>evidenceBatchZip([monthly('2026-13')]),/증빙 월/);
 assert.throws(()=>evidenceBatchZip([monthly('2026-01'),monthly('2026-01')]),/중복/);
 const missing=monthly('2026-01');missing.results.pop();assert.throws(()=>evidenceBatchZip([missing]),/4개 보험/);
 const duplicate=monthly('2026-01');duplicate.results[3].type='health';assert.throws(()=>evidenceBatchZip([duplicate]),/4개 보험/);
 const bad=monthly('2026-01');bad.results[3].type='../secret' as InsuranceType;assert.throws(()=>evidenceBatchZip([bad]),/4개 보험/);
 const invalid=monthly('2026-01');invalid.results[0].bytes=new TextEncoder().encode('notPDF');assert.throws(()=>evidenceBatchZip([invalid]),/생성된 보험 PDF/);
});

test('선택은 정렬·중복제거하며 기간 선택은 연차 안의 월만 반환',()=>{
 assert.deepEqual(normalizeEvidenceMonths(['2026-02','2026-01','2026-02']),['2026-01','2026-02']);
 assert.deepEqual(evidenceMonthsInRange(['2025-07','2025-08','2026-01','2026-06'],'2025-08','2026-01'),['2025-08','2026-01']);
 assert.throws(()=>evidenceMonthsInRange(['2026-01'],'2026-02','2026-01'),/시작 월/);
 assert.throws(()=>normalizeEvidenceMonths(['2026-00']),/증빙 월/);
});

test('모든 선택월 사전검증 후 마스킹은 순차 처리하고 끝난 뒤에만 ZIP을 반환',async()=>{
 const order:string[]=[],progress:number[]=[];let active=0,maxActive=0;
 const bytes=await generateEvidenceBatch({months:['2026-02','2026-01','2026-01'],preflight:month=>{order.push(`ready:${month}`);},process:async(month,type)=>{assert.equal(order.filter(item=>item.startsWith('ready:')).length,2);order.push(`${month}:${type}`);active++;maxActive=Math.max(maxActive,active);await Promise.resolve();active--;return pdf(`${month}-${type}`);},onProgress:value=>progress.push(value.completed)});
 assert.deepEqual(order.slice(0,2),['ready:2026-01','ready:2026-02']);assert.equal(maxActive,1);
 assert.equal(Object.keys(unzipSync(bytes)).length,8);assert.equal(progress.at(-1),8);
});

test('누락 원본·중간실패·기간변경·크기초과는 부분 ZIP 없이 중단한다',async()=>{
 let calls=0;await assert.rejects(generateEvidenceBatch({months:['2026-01','2026-02'],preflight:month=>{if(month==='2026-02')throw new Error('원본 없음');},process:async()=>{calls++;return pdf('test');}}),/원본 없음/);assert.equal(calls,0);
 calls=0;await assert.rejects(generateEvidenceBatch({months:['2026-01','2026-02'],preflight:()=>{},process:async()=>{calls++;if(calls===5)throw new Error('마스킹 실패');return pdf('test');}}),/마스킹 실패/);assert.equal(calls,5);
 let current=true;await assert.rejects(generateEvidenceBatch({months:['2026-01'],preflight:()=>{},process:async()=>{current=false;return pdf('test');},isCurrent:()=>current}),/변경되어/);
 await assert.rejects(generateEvidenceBatch({months:['2026-01'],preflight:()=>{},process:async()=>pdf('test'),maxBytes:7}),/너무 큽니다/);
 await assert.rejects(generateEvidenceBatch({months:['2026-01'],preflight:()=>{},process:async()=>new Uint8Array()}),/생성된 보험 PDF/);
});
