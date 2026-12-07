import type {LocalOriginal} from './pdf-browser';
import type {InsuranceNotice} from './insurance';
import {normalizeInsuranceName} from './name-links.ts';
/** Reattach the same file using saved identity links and exact saved amounts. */
export function matchSavedOriginal(original:LocalOriginal,notice:InsuranceNotice):void{
 if(original.hash!==notice.sourceHash||original.parsed.month!==notice.month||original.parsed.type!==notice.type)throw new Error('저장된 내역과 같은 원본이 아닙니다.');
 const used=new Set<string>(),mapping:Record<string,string>={};
 for(const row of original.parsed.people){
  const matches=notice.entries.filter(entry=>{
   const sameName=normalizeInsuranceName(entry.employeeName)===normalizeInsuranceName(row.name);
   const linked=original.mapping[row.key]===entry.employeeId;
   const sameRow=entry.sourceRow?entry.sourceRow===row.key:sameName||linked;
   // A parser repair can insert previously missed rows and shift every ordinal.
   // Even the same file and amount cannot prove identity from its row number.
   return sameRow&&(sameName||linked)
     &&Object.entries(row.source).every(([key,value])=>Reflect.get(entry.source,key)===value);
  });
  if(matches.length>1||matches[0]&&used.has(matches[0].employeeId))throw new Error('원본 직원 연결이 모호합니다.');
  mapping[row.key]=matches[0]?.employeeId||'excluded';if(matches[0])used.add(matches[0].employeeId);
 }
 if(used.size!==notice.entries.length)throw new Error('저장된 직원 연결과 원본이 다릅니다. 자료 등록 화면에서 확인해주세요.');
 original.mapping=mapping;
}
