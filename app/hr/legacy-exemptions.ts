import {INSURANCE_TYPES,type InsuranceType} from './insurance.ts';
type Employee={id:string;name:string;insuranceExemptions?:readonly string[]};
/** Hydrate a read snapshot only. Never mutate the source object or write a migrated payload automatically. */
export function withLegacyInsuranceExemptions<T extends {employees:Employee[]}>(source:T,incoming:unknown):T{
 const fail=():never=>{throw new Error('기존 보험 제외 설정을 확인하지 못했습니다. 저장하지 말고 다시 연결해주세요.');};
 if(!incoming||typeof incoming!=='object'||Array.isArray(incoming)||!Array.isArray(source.employees))return fail();
 const known=new Map(source.employees.map(e=>[e.id,e]));if(known.size!==source.employees.length)return fail();
 const choices=new Map<string,InsuranceType[]>();
 for(const [id,value] of Object.entries(incoming)){
  const employee=known.get(id),entry=value as {name?:unknown;types?:unknown};
  if(!employee||!entry||typeof entry!=='object'||entry.name!==employee.name||!Array.isArray(entry.types)||!entry.types.length||new Set(entry.types).size!==entry.types.length||entry.types.some(t=>!INSURANCE_TYPES.includes(t)))return fail();
  choices.set(id,entry.types as InsuranceType[]);
 }
 return {...source,employees:source.employees.map(employee=>Array.isArray(employee.insuranceExemptions)||!choices.has(employee.id)?employee:{...employee,insuranceExemptions:choices.get(employee.id)!})};
}
