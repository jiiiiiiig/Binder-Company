import {INSURANCE_TYPES,type InsuranceType} from './insurance.ts';
import {evidenceBatchZip,requireEvidenceMonth,type MonthlyEvidence} from './evidence-zip.ts';

export type EvidenceProgress={completed:number;total:number;month:string;type:InsuranceType};
const DEFAULT_MAX_BYTES=192*1024*1024;

export function normalizeEvidenceMonths(months:readonly string[]):string[]{
 for(const month of months)requireEvidenceMonth(month);
 return [...new Set(months)].sort();
}

/** Select an inclusive interval only from the phase's actual available months. */
export function evidenceMonthsInRange(available:readonly string[],start:string,end:string):string[]{
 requireEvidenceMonth(start);requireEvidenceMonth(end);
 if(start>end)throw new Error('시작 월은 종료 월보다 늦을 수 없습니다.');
 return normalizeEvidenceMonths(available).filter(month=>start<=month&&month<=end);
}

/** All selected months pass preflight before any PDF is generated. Work remains
 * sequential, and a ZIP is returned only when every selected month succeeds.
 * This module neither uploads originals nor stores/caches document contents. */
export async function generateEvidenceBatch(input:{
 months:readonly string[];
 preflight:(month:string)=>void|Promise<void>;
 process:(month:string,type:InsuranceType)=>Promise<Uint8Array>;
 isCurrent?:()=>boolean;
 onProgress?:(progress:EvidenceProgress)=>void;
 maxBytes?:number;
}):Promise<Uint8Array>{
 const months=normalizeEvidenceMonths(input.months),maxBytes=input.maxBytes??DEFAULT_MAX_BYTES;
 if(!months.length)throw new Error('다운로드할 월을 선택해주세요.');
 if(!Number.isFinite(maxBytes)||maxBytes<=0)throw new Error('PDF 처리 한도를 확인해주세요.');
 const assertCurrent=()=>{if(input.isCurrent&&!input.isCurrent())throw new Error('과제·기간 또는 보험 자료가 변경되어 다운로드를 중단했습니다. 다시 선택해주세요.');};
 for(const month of months){assertCurrent();await input.preflight(month);assertCurrent();}
 const results:MonthlyEvidence[]=[],total=months.length*INSURANCE_TYPES.length;let completed=0,size=0;
 for(const month of months){
  const item:MonthlyEvidence={month,results:[]};
  for(const type of INSURANCE_TYPES){
   assertCurrent();input.onProgress?.({completed,total,month,type});
   const bytes=await input.process(month,type);assertCurrent();
   if(!(bytes instanceof Uint8Array)||bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw new Error(`${month}: 생성된 보험 PDF를 확인하지 못했습니다.`);
   size+=bytes.byteLength;
   if(size>maxBytes)throw new Error('선택한 PDF가 너무 큽니다. 월을 나눠서 내려받아주세요.');
   item.results.push({type,bytes});completed++;input.onProgress?.({completed,total,month,type});
  }
  results.push(item);
 }
 assertCurrent();return evidenceBatchZip(results);
}
