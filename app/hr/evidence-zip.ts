import { zipSync } from 'fflate';
import { replaceControlCharacters } from '../text-safety.ts';
import { INSURANCE_TYPES,insuranceLabels,type InsuranceType } from './insurance.ts';

export type EvidencePdf={type:InsuranceType;bytes:Uint8Array};
export type MonthlyEvidence={month:string;results:EvidencePdf[]};
export const evidenceFileLabels:Record<InsuranceType,string>={health:'건강',employment:'고용',pension:'연금',accident:'산재'};

export function requireEvidenceMonth(month:string):void{
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('증빙 월을 확인해주세요.');
}

/** Only generated masked PDFs belong in this ZIP. No originals, employee metadata or JSON. */
export function evidenceBatchZip(months:MonthlyEvidence[]):Uint8Array{
 if(!months.length)throw new Error('다운로드할 월을 선택해주세요.');
 const selected=new Set<string>(),monthNumbers=new Map<string,number>();
 for(const item of months){
  requireEvidenceMonth(item.month);
  if(selected.has(item.month))throw new Error('같은 증빙 월이 중복되어 있습니다.');
  selected.add(item.month);const number=item.month.slice(5);monthNumbers.set(number,(monthNumbers.get(number)||0)+1);
  if(item.results.length!==4||new Set(item.results.map(result=>result.type)).size!==4||item.results.some(result=>!INSURANCE_TYPES.includes(result.type)))throw new Error(`${item.month}: 4개 보험 PDF를 먼저 생성해주세요.`);
  for(const result of item.results)if(!(result.bytes instanceof Uint8Array)||result.bytes.length<5||String.fromCharCode(...result.bytes.slice(0,5))!=='%PDF-')throw new Error(`${item.month}: 생성된 보험 PDF를 확인하지 못했습니다.`);
 }
 const files:Record<string,Uint8Array>={};
 for(const item of [...months].sort((a,b)=>a.month.localeCompare(b.month))){
  const number=item.month.slice(5),folder=`${Number(number)}월`,prefix=monthNumbers.get(number)!>1?`${item.month.slice(0,4)}년/${folder}`:folder,stamp=item.month.replace('-','').slice(2);
  for(const type of INSURANCE_TYPES){const result=item.results.find(result=>result.type===type)!;files[`${prefix}/${evidenceFileLabels[type]} ${stamp}.pdf`]=result.bytes;}
 }
 return zipSync(files,{level:0});
}

/** Compatibility for one-month callers; filenames follow the same new folder convention. */
export function evidenceZip(month:string,results:{label:string;bytes:Uint8Array}[]):Uint8Array{
 const typed=results.map(result=>{const type=INSURANCE_TYPES.find(type=>insuranceLabels[type]===result.label||evidenceFileLabels[type]===result.label);if(!type)throw new Error('4개 보험 PDF를 먼저 생성해주세요.');return {type,bytes:result.bytes};});
 return evidenceBatchZip([{month,results:typed}]);
}

export function evidenceArchiveName(alias:string):string{
 const safe=replaceControlCharacters(alias.replace(/[\\/:*?"<>|]/g, '_'), '_').replace(/\s+/g,' ').trim().replace(/[. ]+$/g,'')||'과제';
 return `${safe} 4대보험고지내역 마스킹.zip`;
}
