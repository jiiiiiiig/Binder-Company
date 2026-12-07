export type InsuranceNameLink={documentName:string;employeeId:string};
export type InsuranceNameChoice=InsuranceNameLink&{expectedEmployeeId:string|null};
import type {InsuranceNotice} from './insurance.ts';
type Person={key:string;name:string};
type Employee={id:string;name:string};
export const normalizeInsuranceName=(name:string)=>name.replace(/\s/g,'').toLowerCase();

/** Exact names and explicitly confirmed links only. Never guess by spelling similarity. */
export function insuranceNameMapping(people:Person[],employees:Employee[],links:InsuranceNameLink[]):Record<string,string>{
 const employeeIds=new Set(employees.map(e=>e.id));
 return Object.fromEntries(people.map(person=>{
  const key=normalizeInsuranceName(person.name);
  const exact=new Set(employees.filter(e=>normalizeInsuranceName(e.name)===key).map(e=>e.id));
  const saved=links.filter(link=>normalizeInsuranceName(link.documentName)===key);
  const targets=new Set(saved.map(link=>link.employeeId));
  if(targets.has('excluded')){
   // A later canonical employee must never disappear because an older settlement row was excluded.
   return [person.key,targets.size!==1?'':exact.size===1?[...exact][0]:exact.size?'':'excluded'];
  }
  const confirmed=new Set(saved.filter(link=>employeeIds.has(link.employeeId)).map(link=>link.employeeId));
  if(confirmed.size===1){
   const employeeId=[...confirmed][0];
   return [person.key,!exact.size||exact.has(employeeId)?employeeId:''];
  }
  return [person.key,confirmed.size===0&&exact.size===1?[...exact][0]:''];
 }));
}

/** Call only after final document approval (or restoration of a previously approved same-hash original). */
export function insuranceNameChoices(people:Person[],mapping:Record<string,string>,employees:Employee[],links:InsuranceNameLink[]):InsuranceNameChoice[]{
 const selected=new Map<string,string>(),choices=new Map<string,InsuranceNameChoice>();
 for(const person of people){
  const employeeId=mapping[person.key];
  if(!employeeId)throw new Error('직원 연결을 먼저 확인해주세요.');
  const employee=employees.find(e=>e.id===employeeId);if(employeeId!=='excluded'&&!employee)throw new Error('현재 직원 목록에 없는 연결입니다.');
  const key=normalizeInsuranceName(person.name);if(!key)throw new Error('문서 이름이 비어 있습니다.');
  if(selected.has(key)&&selected.get(key)!==employeeId)throw new Error('같은 문서 이름이 서로 다른 직원에게 연결되었습니다.');
  selected.set(key,employeeId);
  const previous=links.filter(link=>normalizeInsuranceName(link.documentName)===key);
  if(new Set(previous.map(link=>link.employeeId)).size>1)throw new Error('저장된 이름 연결이 중복되었습니다.');
  const exact=employees.filter(e=>normalizeInsuranceName(e.name)===key);
  if(employeeId==='excluded'||previous.length||exact.length!==1||exact[0].id!==employeeId){
   choices.set(key,{documentName:person.name,employeeId,expectedEmployeeId:previous[0]?.employeeId||null});
  }
 }
 return [...choices.values()];
}

export type InsuranceIdentityIssue={month:string;documentName:string;reason:'unlinked'|'conflict'|'duplicate';affectedEmployeeIds?:string[]};
/** Apply the saved identity registry to calculation inputs without rewriting saved notices. */
export function resolveInsuranceNameLinks(notices:InsuranceNotice[],employees:Employee[],links:InsuranceNameLink[]){
 const ids=new Set(employees.map(employee=>employee.id)),issues:InsuranceIdentityIssue[]=[];
 const resolved=notices.map(notice=>{
  const candidates=notice.entries.map(entry=>{
   const key=normalizeInsuranceName(entry.employeeName);
   const confirmed=links.filter(link=>normalizeInsuranceName(link.documentName)===key);
   const target=insuranceNameMapping([{key:'entry',name:entry.employeeName}],employees,links).entry;
   if(ids.has(entry.employeeId)){
    if(confirmed.length&&target&&target!==entry.employeeId)issues.push({month:notice.month,documentName:entry.employeeName,reason:'conflict',affectedEmployeeIds:[entry.employeeId,...(ids.has(target)?[target]:[])]});
    return entry;
   }
   if(target&&target!=='excluded'&&confirmed.some(link=>link.employeeId===target))return {...entry,employeeId:target,employeeName:employees.find(employee=>employee.id===target)!.name};
   issues.push({month:notice.month,documentName:entry.employeeName,reason:confirmed.length?'conflict':'unlinked'});
   return entry;
  });
  const counts=new Map<string,number>();for(const entry of candidates)counts.set(entry.employeeId,(counts.get(entry.employeeId)||0)+1);
  const entries=candidates.map((entry,index)=>{
   if(entry!==notice.entries[index]&&(counts.get(entry.employeeId)||0)>1){issues.push({month:notice.month,documentName:notice.entries[index].employeeName,reason:'duplicate',affectedEmployeeIds:[entry.employeeId]});return notice.entries[index];}
   return entry;
  });
  return entries.some((entry,index)=>entry!==notice.entries[index])?{...notice,entries}:notice;
 });
 return {notices:resolved,issues};
}
