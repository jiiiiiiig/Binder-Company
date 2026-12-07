/** Separate module grants remain separate. A shared row never implies shared access. */
export const SETTINGS_OWNER='owner@example.invalid';
export type AccessChoice='none'|'viewer'|'editor';
export type HrChoice=AccessChoice|'admin';
export type HrAccessRow={email:string;display_name:string|null;role:'admin'|'editor'|'viewer';active:boolean;created_at?:string};
export type FinanceAccessRow={email:string;role:'editor'|'viewer';active:boolean;version:number;updatedAt:string};
export type GlobalAccessRow={email:string;name:string;hr:HrChoice;finance:AccessChoice};
export type HrAccessWrite=Pick<HrAccessRow,'email'|'display_name'|'role'|'active'>;
export type FinanceAccessWrite={email:string;role:'editor'|'viewer';active:boolean;version:number};
export const accessEmail=(email:string)=>email.trim().toLowerCase();
export const isSettingsOwner=(email:string,ownerEmail=SETTINGS_OWNER)=>accessEmail(email)===accessEmail(ownerEmail);
export function accessMap<T extends {email:string}>(rows:T[]):Map<string,T>{
 const map=new Map<string,T>();for(const row of rows){const key=accessEmail(row.email);if(map.has(key))throw new Error(`이메일이 중복된 기존 명단을 먼저 확인해주세요: ${key}`);map.set(key,row);}return map;
}
export const hrComparable=(row:HrAccessRow|undefined)=>row?JSON.stringify({email:accessEmail(row.email),name:(row.display_name||'').trim(),role:row.role,active:row.active}):null;
export function combineAccessRows(hr:HrAccessRow[],finance:FinanceAccessRow[],ownerEmail=SETTINGS_OWNER):GlobalAccessRow[]{
 const h=accessMap(hr),f=accessMap(finance),emails=new Set([ownerEmail,...h.keys(),...f.keys()]);
 return [...emails].sort((a,b)=>a===ownerEmail?-1:b===ownerEmail?1:a.localeCompare(b)).map(email=>({email,name:(h.get(email)?.display_name||'').trim(),hr:h.get(email)?.active?h.get(email)!.role:'none',finance:f.get(email)?.active?f.get(email)!.role:'none'}));
}
export function planAccessRow(row:GlobalAccessRow,hr:HrAccessRow|undefined,finance:FinanceAccessRow|undefined,ownerEmail=SETTINGS_OWNER):{hr:HrAccessWrite|null;finance:FinanceAccessWrite|null}{
 if(isSettingsOwner(row.email,ownerEmail))return {hr:null,finance:null};
 const name=row.name.trim(),hrChoice=hr?.active?hr.role:'none',financeChoice=finance?.active?finance.role:'none';
 const hrChanged=(!hr&&!finance)||name!==(hr?.display_name||'').trim()||row.hr!==hrChoice;
 // Disabling a legacy administrator preserves its underlying role. Renaming a
 // finance-only person creates an inactive HR row, never an implicit HR grant.
 const hrWrite=hrChanged?{email:accessEmail(row.email),display_name:name||null,role:row.hr==='none'?(hr?.role||'viewer'):row.hr,active:row.hr!=='none'}:null;
 const financeWrite=row.finance!==financeChoice?{email:accessEmail(row.email),role:row.finance==='none'?(finance?.role||'viewer'):row.finance,active:row.finance!=='none',version:finance?.version||0}:null;
 return {hr:hrWrite,finance:financeWrite};
}
export const sameHrBase=(before:HrAccessRow|undefined,current:HrAccessRow|undefined)=>hrComparable(before)===hrComparable(current);
/** Exact raw fields, including NULL and whitespace, are the atomic UPDATE guard. */
export const hrCasIdentity=(row:HrAccessRow)=>({email:row.email,role:row.role,active:row.active,displayName:row.display_name});
