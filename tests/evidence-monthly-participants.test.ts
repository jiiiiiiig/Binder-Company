import assert from 'node:assert/strict';
import {test} from 'node:test';
import {unzipSync,strFromU8} from 'fflate';
import {evidenceReadiness,participatingEmployeeIds} from '../app/hr/evidence.ts';
import {generateEvidenceBatch} from '../app/hr/evidence-batch.ts';
import {INSURANCE_TYPES,type InsuranceNotice,type NoticeAmounts} from '../app/hr/insurance.ts';
const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:0,careBilledTotal:0},{type:'pension',employee:0,employer:0},{type:'employment',employeeUnemployment:0,employerUnemployment:0,employerSupport:0},{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0}];
const employees=[{id:'A',name:'검증A',joined:'2024-01',left:'2026-02',salaries:{}},{id:'B',name:'검증B',joined:'2026-02',left:null,salaries:{}}];
const project={id:'P',status:'참여중',start:'2026-01',end:'2026-12',multiplier:false,phases:[{start:'2026-01',end:'2026-12'}],allocations:[{employeeId:'A',kind:'현금' as const,rates:{'2026-01':100,'2026-02':100}},{employeeId:'B',kind:'현물' as const,rates:{'2026-01':100,'2026-02':25}}]};
const months=['2026-01','2026-02'];
const notices:InsuranceNotice[]=months.flatMap(month=>sources.map(source=>({id:`${month}-${source.type}`,version:1,month,type:source.type,sourceHash:`${month.slice(-2)}${INSURANCE_TYPES.indexOf(source.type)}`.padEnd(64,'a'),uploadedAt:`${month}-21`,entries:employees.map(employee=>({employeeId:employee.id,employeeName:employee.name,source}))})));

test('여러 월 ZIP은 각 월의 실제 참여인력으로 따로 처리하고 한 월의 명단을 재사용하지 않는다',async()=>{
 assert.deepEqual(participatingEmployeeIds(project,employees,'2026-01'),['A']);
 assert.deepEqual(participatingEmployeeIds(project,employees,'2026-02'),['B']);
 const snapshot=JSON.stringify({project,employees,notices}),ready=new Map<string,string[]>();
 const bytes=await generateEvidenceBatch({months,preflight:month=>{
  const value=evidenceReadiness({role:'admin',project,employees,month,notices,selectedHashes:notices.map(notice=>notice.sourceHash)});
  assert.equal(value.allowed,true);ready.set(month,value.participants);
 },process:async(month,type)=>new TextEncoder().encode(`%PDF-masked-${type}-${ready.get(month)!.join(',')}`)});
 const files=unzipSync(bytes);assert.equal(Object.keys(files).length,8);
 for(const type of INSURANCE_TYPES){const label={health:'건강',pension:'연금',employment:'고용',accident:'산재'}[type];
  assert.equal(strFromU8(files[`1월/${label} 2601.pdf`]),`%PDF-masked-${type}-A`);
  assert.equal(strFromU8(files[`2월/${label} 2602.pdf`]),`%PDF-masked-${type}-B`);
 }
 assert.equal(JSON.stringify({project,employees,notices}),snapshot);
});

test('선택월의 미등록·미연결·조회권한은 일부 월 생성을 시작하기 전에 전부 차단한다',async()=>{
 for(const mode of ['unregistered','disconnected','viewer'] as const){let generated=0;
  await assert.rejects(generateEvidenceBatch({months,preflight:month=>{
   const value=evidenceReadiness({role:mode==='viewer'?'viewer':'admin',project,employees,month,notices:mode==='unregistered'?notices.filter(notice=>notice.id!=='2026-02-health'):notices,selectedHashes:mode==='disconnected'?notices.filter(notice=>notice.id!=='2026-02-health').map(notice=>notice.sourceHash):notices.map(notice=>notice.sourceHash)});
   if(!value.allowed)throw new Error(value.issues.join(' '));
  },process:async()=>{generated++;return new TextEncoder().encode('%PDF-masked');}}));
  assert.equal(generated,0,mode);
 }
});
