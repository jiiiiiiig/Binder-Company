import type { ImportCell,ImportSheet } from '../finance/import.ts';
import { insuranceTypesFromFileName } from './insurance-file-rules.ts';
import { insuranceWorkbookHeader } from './insurance-workbook.ts';
import { INSURANCE_TYPES,type InsuranceType } from './insurance.ts';
const text=(c:ImportCell|undefined)=>String(c&&typeof c==='object'?c.value??'':c??'');
function monthsIn(value:string,compact=true){
 const normalized=value.normalize('NFKC'),months=new Set<string>();
 for(const match of normalized.matchAll(/(?<!\d)(20\d{2})\s*(?:년\s*|[-_./])\s*(0?[1-9]|1[0-2])(?:\s*월)?(?!\d)/g))months.add(match[1]+'-'+match[2].padStart(2,'0'));
 if(compact)for(const match of normalized.matchAll(/(?<!\d)(20\d{2})(0[1-9]|1[0-2])(?!\d)/g))months.add(match[1]+'-'+match[2]);
 return months;
}
/** Identity/amount/date data rows are never used to infer a document's billing month. */
export function detectWorkbookMetadata(sheets:ImportSheet[],fileName:string):{type:InsuranceType|null;month:string|null;monthConflict:boolean}{
 const visible=sheets.filter(s=>!s.hidden),types=new Set<InsuranceType>();
 for(const sheet of visible){const matches=INSURANCE_TYPES.filter(type=>{try{return !!insuranceWorkbookHeader(sheet,type);}catch{return false;}});
  // Employment's merged final-total caption can resemble the accident total.
  for(const type of matches)if(type!=='accident'||!matches.includes('employment'))types.add(type);
 }
 const named=insuranceTypesFromFileName(fileName),normalizedName=fileName.normalize('NFKC');
 // Explicit filename rules win for classification. Financial parsing still
 // independently requires that kind's specified monetary columns before saving.
 const type=named.length===1?named[0]:named.length>1?null:types.size===1?[...types][0]:null,months=monthsIn(normalizedName);
 if(!months.size&&named.length){
  for(const match of normalizedName.matchAll(/(?<!\d)(\d{2})(0[1-9]|1[0-2])(?!\d)/g))months.add('20'+match[1]+'-'+match[2]);
 }
 for(const sheet of visible){
  let end=3;if(type)try{end=insuranceWorkbookHeader(sheet,type)?.row??3;}catch{/* Optional metadata may be absent; preserve the existing fallback. */}
  for(let row=0;row<=Math.min(end,20);row++)for(let column=0;column<(sheet.rows[row]?.length||0);column++){
   const value=text(sheet.rows[row][column]),label=/고지\s*(?:년월|연월|월)|부과\s*(?:년월|연월|월)|귀속\s*(?:년월|연월|월)|납부\s*(?:년월|연월|월)|산정\s*(?:년월|연월)/.test(value);
   if(label){for(const part of [value,text(sheet.rows[row][column+1]),text(sheet.rows[row+1]?.[column])])for(const month of monthsIn(part))months.add(month);}
   else if(/보험|연금/.test(value)||/^\s*20\d{2}\s*(?:년|[-_./])\s*\d{1,2}\s*(?:월)?\s*$/.test(value))for(const month of monthsIn(value,false))months.add(month);
  }
 }
 return {type,month:months.size===1?[...months][0]:null,monthConflict:months.size>1};
}
