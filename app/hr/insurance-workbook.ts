import type {ImportCell,ImportSheet} from '../finance/import.ts';
import {readFinanceWorkbook} from '../finance/workbook-reader.ts';
import type {InsuranceType,NoticeAmounts,InsuranceNotice} from './insurance.ts';
import {validateNotice} from './insurance.ts';

export type WorkbookPerson={key:string;name:string;source:NoticeAmounts};
export type InsuranceWorkbook={hash:string;month:string;type:InsuranceType;people:WorkbookPerson[];columns:string[];skippedUnnamed:number;skippedInactive?:number;optionalColumn:boolean};
const value=(cell:ImportCell|undefined)=>cell&&typeof cell==='object'?cell.value:cell;
const text=(cell:ImportCell|undefined)=>String(value(cell)??'');
const norm=(s:string)=>s.normalize('NFKC').replace(/[\s\n\r·ㆍ_()（）]/g,'').toLowerCase();
const nameHeaders=new Set(['성명','이름','가입자명','가입자성명','근로자명','근로자성명','피보험자명','피보험자성명','직원명']);
function heading(sheet:ImportSheet,row:number,column:number,inheritGroup=false){
 const merge=sheet.merges?.find(m=>m.startRow<=row&&row<=m.endRow&&m.startColumn<=column&&column<=m.endColumn);
 const current=text(sheet.rows[merge?.startRow??row]?.[merge?.startColumn??column]);if(current||merge||!inheritGroup)return current;
 // CSV has no merge metadata. Carry only a recognized parent heading across
 // its empty header cells, never across body rows or over another parent.
 for(let c=column-1;c>=Math.max(0,column-12);c--){const previous=text(sheet.rows[row]?.[c]);if(!previous.trim())continue;return /산정보험료|재산정보험료|정산보험료|보험료합계|보험료지원금|건강보험|장기요양보험/.test(norm(previous))?previous:'';}
 return '';
}
function won(cell:ImportCell|undefined,row:number):number{
 if(cell&&typeof cell==='object'&&(cell.unverified||cell.error))throw new Error(`${row+1}행의 금액 셀에 확인되지 않은 수식 또는 오류가 있습니다. Excel에서 계산 후 저장해주세요.`);
 const raw=value(cell);if(raw===null||raw===undefined||typeof raw==='string'&&/^[\s\-–—]*$/.test(raw))return 0;
 if(typeof raw==='number'){if(Number.isSafeInteger(raw))return raw;throw new Error(`${row+1}행 금액은 원 단위 정수여야 합니다.`);}
 const input=String(raw).trim().replace(/,/g,'').replace(/원$/,'').trim(),negative=/^\(\d+\)$/.test(input),number=negative?-Number(input.slice(1,-1)):Number(input);
 if(!/^-?\d+$/.test(input)&&!negative||!Number.isSafeInteger(number))throw new Error(`${row+1}행의 금액을 확인해주세요. 빈칸은 0원으로 처리하며 글자 오류는 임의로 0원으로 바꾸지 않습니다.`);
 return number;
}
type Header={row:number;name:number;columns:number[];labels:string[];optional:number|null;pensionAfterSupport?:{employer:number;employee:number|null}};
/** Match the exact employer columns specified by the user; no fixed Excel letters. */
export function insuranceWorkbookHeader(sheet:ImportSheet,type:InsuranceType):Header|null{
 const found:Header[]=[];
 for(let row=0;row<Math.min(sheet.rows.length,80);row++)for(let name=0;name<(sheet.rows[row]?.length||0);name++){
  if(!nameHeaders.has(norm(text(sheet.rows[row][name]))))continue;
  for(let end=row;end<=Math.min(row+4,sheet.rows.length-1);end++){
   const width=Math.max(...sheet.rows.slice(Math.max(0,row-4),end+1).map(r=>r.length));
   const labels=Array.from({length:width},(_,column)=>Array.from({length:end-Math.max(0,row-4)+1},(_,index)=>{const headerRow=Math.max(0,row-4)+index;return heading(sheet,headerRow,column,headerRow<end);}).filter(Boolean).join(' '));
   const own=Array.from({length:width},(_,column)=>sheet.rows.slice(row,end+1).map(r=>norm(text(r[column]))).join(''));
   let columns:number[]=[],optional:number|null=null,pensionAfterSupport:Header['pensionAfterSupport'];
   if(type==='pension'){
    columns=own.flatMap((label,c)=>label.includes('사용자부담금')?[c]:[]);
    const employee=own.flatMap((label,c)=>/^(근로자기여금|본인기여금|가입자기여금|근로자부담금|개인부담금)(원)?$/.test(label)?[c]:[]);
    // Pension exports repeat these captions before/after the support deduction.
    // The latter is populated only for eligible people, so a blank adjustment
    // is absent, while an explicit zero/refund is an authoritative adjustment.
    if(columns.length===2){
     const before=columns.filter(c=>/보험료지원금공제전/.test(norm(labels[c]))),after=columns.filter(c=>/보험료지원금공제후/.test(norm(labels[c])));
     if(before.length===1&&after.length===1){
      const personalBefore=employee.filter(c=>/보험료지원금공제전/.test(norm(labels[c]))),personalAfter=employee.filter(c=>/보험료지원금공제후/.test(norm(labels[c])));
      if(personalBefore.length<=1&&personalAfter.length<=1){columns=before;optional=personalBefore[0]??null;pensionAfterSupport={employer:after[0],employee:personalAfter[0]??null};}
     }
    }else if(employee.length===1)optional=employee[0];
   }else if(type==='health'){
    columns=own.flatMap((label,c)=>label.includes('고지보험료')?[c]:[]);
    if(columns.length===2){const care=columns.filter(c=>/장기요양|요양보험/.test(norm(labels[c]))),health=columns.filter(c=>/건강보험/.test(norm(labels[c]))&&!care.includes(c));
     if(care.length===1&&health.length===1)columns=[health[0],care[0]]; // Otherwise the two ordered sections follow the user-specified health, care order.
    }
   }else if(type==='employment'){
    const a=own.flatMap((label,c)=>label.includes('사업주실업급여보험료')?[c]:[]),b=own.flatMap((label,c)=>label.includes('사업주고안직능보험료')?[c]:[]);
    const pairs=a.flatMap(first=>b.includes(first+1)?[[first,first+1]]:[]);
    const totalPairs=pairs.filter(pair=>pair.every(c=>/보험료합계.*1\+2\+3/.test(norm(labels[c]))));
    // Count-independent: monthly/recalculated/settlement groups can repeat the
    // same leaf captions three, four or more times. Only the final total pair wins.
    const chosen=(totalPairs.length?totalPairs:pairs).at(-1);if(chosen)columns=chosen;
    if(chosen&&own[chosen[0]-1]?.includes('근로자실업급여보험료'))optional=chosen[0]-1;
   }else{
    columns=own.flatMap((label,c)=>label.includes('보험료합계')&&(label.includes('1+2+3')||label.includes('①+②+③'))?[c]:[]);
    const wage=own.flatMap((label,c)=>/^(임금채권부담금|임금채권보장부담금)(원)?$/.test(label)?[c]:[]);if(wage.length===1)optional=wage[0];
   }
   const required=type==='health'||type==='employment'?2:1;
   if(columns.length!==required||new Set(columns).size!==required)continue;
   const monetaryColumns=[...columns,...(pensionAfterSupport?[pensionAfterSupport.employer]:[])];
   if(monetaryColumns.some(c=>/천원|만원/.test(labels[c])))throw new Error('보험 금액은 원 단위 Excel을 선택해주세요.');
   found.push({row:end,name,columns,labels:monetaryColumns.map(c=>labels[c]),optional,...(pensionAfterSupport?{pensionAfterSupport}:{})});break;
  }
 }
 if(!found.length)return null;
 // Repeated table headers are allowed; genuinely different mappings are ambiguous.
 const first=found[0],key=(h:Header)=>JSON.stringify([h.name,h.columns,h.optional,h.pensionAfterSupport??null]);if(found.some(h=>key(h)!==key(first)))throw new Error('시트 안의 보험 금액 열 구성이 여러 가지입니다. 보험별 표를 나누어 선택해주세요.');
 return first;
}
export function parseInsuranceSheets(sheets:ImportSheet[],month:string,type:InsuranceType,options:{skipName?:(name:string)=>boolean}={}):Omit<InsuranceWorkbook,'hash'>{
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('등록할 고지 월을 선택해주세요.');
 const candidates=sheets.filter(s=>!s.hidden).flatMap(sheet=>{const header=insuranceWorkbookHeader(sheet,type);return header?[{sheet,header}]:[];});
 if(candidates.length!==1)throw new Error(candidates.length?'같은 보험 표가 여러 시트에 있습니다. 등록할 시트만 담긴 Excel을 선택해주세요.':'직원 이름과 지정한 보험 금액 열을 찾지 못했습니다. 선택한 보험 종류와 Excel 머리글을 확인해주세요.');
 const {sheet,header}=candidates[0],people:WorkbookPerson[]=[],seenNames=new Set<string>();let skippedUnnamed=0,skippedInactive=0;
 for(let r=header.row+1;r<sheet.rows.length;r++){
  const cells=sheet.rows[r],name=text(cells[header.name]).trim().replace(/\s+/g,' '),normalized=norm(name);
  if(nameHeaders.has(normalized)||/^(합계|총계|소계|계|총합계|전체합계)(\d+명)?$/.test(normalized))continue;
  if(!name){if([...header.columns,...(header.pensionAfterSupport?[header.pensionAfterSupport.employer]:[])].some(c=>text(cells[c]).trim()&&!/^[\s\-–—]*$/.test(text(cells[c]))))skippedUnnamed++;continue;}
  if(!/\p{L}/u.test(name)||name.length>100)throw new Error(`${r+1}행의 직원 이름을 확인해주세요.`);
  if(options.skipName?.(name)){skippedInactive++;continue;}
  if(seenNames.has(normalized))throw new Error('같은 문서 이름이 여러 행에 있습니다. 중복 행을 확인한 뒤 등록해주세요.');seenNames.add(normalized);
  const populated=(cell:ImportCell|undefined)=>!!(cell&&typeof cell==='object'&&(cell.unverified||cell.error))||value(cell)!==null&&value(cell)!==undefined&&String(value(cell)).trim()!=='';
  const adjustment=header.pensionAfterSupport,employerColumn=adjustment&&populated(cells[adjustment.employer])?adjustment.employer:header.columns[0],personalColumn=adjustment?.employee!==null&&adjustment?.employee!==undefined&&populated(cells[adjustment.employee])?adjustment.employee:header.optional;
  const a=won(cells[employerColumn],r),b=header.columns.length>1?won(cells[header.columns[1]],r):0,optional=personalColumn===null?0:won(cells[personalColumn],r);
  const source:NoticeAmounts=type==='health'?{type,healthBilledTotal:a,careBilledTotal:b}:type==='pension'?{type,employee:optional,employer:a}:type==='employment'?{type,employeeUnemployment:optional,employerUnemployment:a,employerSupport:b}:{type,billedEmployerTotal:a,wageClaimIncluded:optional};
  people.push({key:'row-'+(people.length+1),name,source});
 }
 if(!people.length&&!skippedInactive)throw new Error('등록할 직원 행이 없습니다. 기존 보험 금액은 유지됩니다.');
 return {month,type,people,columns:header.labels,skippedUnnamed,...(skippedInactive?{skippedInactive}:{}),optionalColumn:header.optional!==null||header.pensionAfterSupport?.employee!==null&&header.pensionAfterSupport?.employee!==undefined};
}
export async function readInsuranceWorkbook(file:File,month:string,type:InsuranceType):Promise<InsuranceWorkbook>{
 const inspected=await inspectInsuranceWorkbook(file);return {...parseInsuranceSheets(inspected.sheets,month,type),hash:inspected.hash};
}
/** Read once per selected file, then resolve metadata before financial parsing. */
export async function inspectInsuranceWorkbook(file:File):Promise<{hash:string;sheets:ImportSheet[]}>{
 if(file.size>20*1024*1024)throw new Error('Excel·CSV 파일은 20MB 이하로 선택해주세요.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 try{const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  const result=await readFinanceWorkbook({name:file.name,size:file.size,arrayBuffer:async()=>bytes.slice().buffer});
  return {sheets:result.sheets,hash};
 }finally{bytes.fill(0);}
}
export function noticeFromWorkbook(workbook:InsuranceWorkbook,mapping:Record<string,string>,employees:{id:string;name:string}[],version:number,previous:InsuranceNotice|null=null):InsuranceNotice{
 const entries=workbook.people.flatMap(person=>{const id=mapping[person.key];if(!id)throw new Error('문서 이름과 직원을 연결해주세요.');if(id==='excluded')return [];const employee=employees.find(e=>e.id===id);if(!employee)throw new Error('현재 직원 목록과 이름 연결을 확인해주세요.');
  const prior=previous?.entries.find(e=>e.employeeId===id)?.source;let source=person.source;
  // An employer-only workbook must not erase an already registered personal share
  // or accident breakdown. Missing new employees start at zero, as requested.
  if(!workbook.optionalColumn&&prior?.type===source.type){
   if(source.type==='pension'&&prior.type==='pension')source={...source,employee:prior.employee};
   if(source.type==='employment'&&prior.type==='employment')source={...source,employeeUnemployment:prior.employeeUnemployment};
   if(source.type==='accident'&&prior.type==='accident')source={...source,wageClaimIncluded:prior.wageClaimIncluded};
  }
  return [{employeeId:id,employeeName:employee.name,sourceRow:person.key,source}];});
 if(!entries.length)throw new Error('등록할 직원 연결이 없습니다.');
 const notice={id:crypto.randomUUID(),version,month:workbook.month,type:workbook.type,entries,uploadedAt:new Date().toISOString(),sourceHash:workbook.hash};validateNotice(notice);return notice;
}
