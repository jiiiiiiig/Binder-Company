import {insuranceNameMapping,normalizeInsuranceName,type InsuranceNameLink} from './name-links.ts';
export type WorkbookEmployee={id:string;name:string;left?:string|null};
/** `left` is the first NON-working month, as in isActiveEmploymentMonth.
 * Include the last working month; skip from `left` onward, only for an exact or
 * confirmed identity. Unknown dates and active namesakes stay in review.
 */
export function priorRetirementMatcher(month:string,employees:WorkbookEmployee[],links:InsuranceNameLink[]){
 const retired=new Set(employees.filter(e=>typeof e.left==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(e.left)&&e.left<=month).map(e=>e.id));
 return (name:string)=>{const target=insuranceNameMapping([{key:'row',name}],employees,links).row;return retired.has(target)&&!employees.some(e=>normalizeInsuranceName(e.name)===normalizeInsuranceName(name)&&!retired.has(e.id));};
}
