import type {InsuranceNotice} from './insurance.ts';
import {noticeFromWorkbook,type InsuranceWorkbook} from './insurance-workbook.ts';
import {insuranceNameMapping,insuranceNameChoices,type InsuranceNameLink,type InsuranceNameChoice} from './name-links.ts';
import {planInsuranceReimport,partialInsuranceFingerprint,assertInsuranceWriteReceipt} from './insurance-reimport.ts';
import type {UploadOutcome} from './upload-queue.ts';
export type WorkbookReview={workbook:InsuranceWorkbook;mapping:Record<string,string>;links:InsuranceNameLink[];previous:InsuranceNotice|null;next:InsuranceNotice|null;reason:'names'|'changes'|'concurrent'};
export type WorkbookDecision={action:'apply'|'skip'|'stop';mapping:Record<string,string>};
export type WorkbookRepository={load:()=>Promise<InsuranceNotice[]>;loadNames:()=>Promise<InsuranceNameLink[]>;save:(notice:InsuranceNotice,version:number,names:InsuranceNameChoice[])=>Promise<InsuranceNotice>};
/** Sequential queue caller awaits reviews; no other file can save while one is open. */
export async function registerWorkbook(input:{workbook:InsuranceWorkbook;employees:{id:string;name:string}[];repository:WorkbookRepository;initialLinks?:InsuranceNameLink[];review:(draft:WorkbookReview)=>Promise<WorkbookDecision>;active:()=>boolean;onNotices:(notices:InsuranceNotice[])=>void}):Promise<UploadOutcome>{
 const {workbook,employees,repository}=input;
 if(!input.active())return 'stopped';
 if(!workbook.people.length&&workbook.skippedInactive)return 'skipped';
 for(let attempt=0;attempt<3;attempt++){
  if(!input.active())return 'stopped';
  const [latest,links]=await Promise.all([repository.load(),attempt===0&&input.initialLinks?Promise.resolve(input.initialLinks):repository.loadNames()]);if(!input.active())return 'stopped';input.onNotices(latest);
  const previous=latest.find(n=>n.month===workbook.month&&n.type===workbook.type)||null;
  let mapping=insuranceNameMapping(workbook.people,employees,links),next:InsuranceNotice|null=null;
  const unmatched=workbook.people.some(p=>!mapping[p.key]);
  if(!unmatched)next=noticeFromWorkbook(workbook,mapping,employees,(previous?.version||0)+1,previous);
  const partialRows=workbook.skippedUnnamed+(workbook.skippedInactive||0),initial=next?planInsuranceReimport(previous,next,partialRows):null;
  if(attempt||unmatched||initial?.action==='review'||initial?.action==='merge'){
   const choice=await input.review({workbook,mapping,links,previous,next,reason:attempt?'concurrent':unmatched?'names':'changes'});
   if(choice.action==='stop'||!input.active())return 'stopped';if(choice.action==='skip')return 'kept';mapping=choice.mapping;
   const [fresh,freshLinks]=await Promise.all([repository.load(),repository.loadNames()]);if(!input.active())return 'stopped';
   const now=fresh.find(n=>n.month===workbook.month&&n.type===workbook.type)||null;
   if((now?.version||0)!==(previous?.version||0)||JSON.stringify([...freshLinks].sort((a,b)=>a.documentName.localeCompare(b.documentName)))!==JSON.stringify([...links].sort((a,b)=>a.documentName.localeCompare(b.documentName))))continue;
  }
  next=noticeFromWorkbook(workbook,mapping,employees,(previous?.version||0)+1,previous);
  const plan=planInsuranceReimport(previous,next,partialRows);
  if(plan.action==='link'||plan.action==='unchanged-partial')return 'kept';
  if(plan.action==='merge')next={...plan.merged,sourceHash:await partialInsuranceFingerprint(previous!.sourceHash,next.sourceHash)};
  if(!input.active())return 'stopped';
  const saved=await repository.save(next,previous?.version||0,insuranceNameChoices(workbook.people,mapping,employees,links));assertInsuranceWriteReceipt(next,saved);
  if(input.active())input.onNotices([...latest.filter(n=>n.month!==saved.month||n.type!==saved.type),saved]);
  return 'saved';
 }
 throw new Error('다른 사용자가 같은 내역을 계속 변경하고 있습니다. 이 파일은 저장하지 않았습니다.');
}
