import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {accessMap,combineAccessRows,hrCasIdentity,planAccessRow,sameHrBase,SETTINGS_OWNER,type FinanceAccessRow,type GlobalAccessRow,type HrAccessRow} from '../app/settings/access-state.ts';
const hr=(patch:Partial<HrAccessRow>={}):HrAccessRow=>({email:'user@example.invalid',display_name:'사용자',role:'viewer',active:true,...patch});
const finance=(patch:Partial<FinanceAccessRow>={}):FinanceAccessRow=>({email:'user@example.invalid',role:'editor',active:true,version:4,updatedAt:'2026-10-30T00:00:00Z',...patch});
test('Global access: merge preserves separate grants, inactive rows and owner without assigning any access',()=>{
 const result=combineAccessRows([hr(),hr({email:'hr-off@example.invalid',active:false,role:'admin'})],[finance({email:'finance-only@example.invalid'})]);
 assert.equal(result[0].email,SETTINGS_OWNER);assert.equal(result.find(row=>row.email==='user@example.invalid')?.finance,'none');
 assert.equal(result.find(row=>row.email==='finance-only@example.invalid')?.hr,'none');assert.equal(result.find(row=>row.email==='hr-off@example.invalid')?.hr,'none');
});
test('Global access: unchanged members produce no writes including hidden inactive legacy roles',()=>{
 const h=hr({active:false,role:'admin'}),f=finance({active:false});const row=combineAccessRows([h],[f]).find(row=>row.email===h.email)!;
 assert.deepEqual(planAccessRow(row,h,f),{hr:null,finance:null});
});
test('Global access: renaming finance-only user creates inactive HR identity without implicit permission',()=>{
 const f=finance(),row:GlobalAccessRow={email:f.email,name:'새 이름',hr:'none',finance:'editor'},plan=planAccessRow(row,undefined,f);
 assert.deepEqual(plan.hr,{email:f.email,display_name:'새 이름',role:'viewer',active:false});assert.equal(plan.finance,null);
});
test('Global access: name changes and disabling preserve existing HR admin rather than downgrade or expand grants',()=>{
 const h=hr({role:'admin'}),nameOnly=planAccessRow({email:h.email,name:'이름 수정',hr:'admin',finance:'none'},h,undefined);
 assert.equal(nameOnly.hr?.role,'admin');assert.equal(nameOnly.hr?.active,true);assert.equal(nameOnly.finance,null);
 const disabled=planAccessRow({email:h.email,name:'사용자',hr:'none',finance:'none'},h,undefined);assert.equal(disabled.hr?.role,'admin');assert.equal(disabled.hr?.active,false);
});
test('Global access: a new staged row starts with neither module allowed; finance writes use exact old version',()=>{
 const row:GlobalAccessRow={email:'new@example.invalid',name:'',hr:'none',finance:'none'};assert.equal(planAccessRow(row,undefined,undefined).hr?.active,false);assert.equal(planAccessRow(row,undefined,undefined).finance,null);
 const h=hr(),f=finance(),plan=planAccessRow({email:h.email,name:'사용자',hr:'viewer',finance:'none'},h,f);
 assert.equal(plan.hr,null);assert.deepEqual(plan.finance,{email:h.email,role:'editor',active:false,version:4});
});
test('Global access: only successful module base advances; failed module draft remains dirty for precise partial failure handling',()=>{
 const h=hr(),f=finance(),draft:GlobalAccessRow={email:h.email,name:'수정 이름',hr:'editor',finance:'viewer'};
 const first=planAccessRow(draft,h,f);assert.ok(first.hr);assert.ok(first.finance);
 const afterHrSuccess=planAccessRow(draft,{...h,...first.hr},f);assert.equal(afterHrSuccess.hr,null);assert.equal(afterHrSuccess.finance?.version,4);assert.equal(afterHrSuccess.finance?.role,'viewer');
 const afterBoth=planAccessRow(draft,{...h,...first.hr},{...f,...first.finance,version:5});assert.deepEqual(afterBoth,{hr:null,finance:null});
});
test('Global access: owner rows are immutable and conflicts detect name/role/active changes',()=>{
 assert.deepEqual(planAccessRow({email:SETTINGS_OWNER,name:'위조',hr:'none',finance:'none'},undefined,undefined),{hr:null,finance:null});
 const h=hr();assert.equal(sameHrBase(h,hr()),true);assert.equal(sameHrBase(h,hr({role:'editor'})),false);assert.equal(sameHrBase(h,hr({active:false})),false);assert.equal(sameHrBase(h,hr({display_name:'다른 이름'})),false);assert.equal(sameHrBase(h,undefined),false);
 assert.throws(()=>accessMap([h,hr({email:' USER@example.invalid '})]),/중복/);
});
test('Global access: atomic HR comparison keeps exact original email, role, active and nullable display name',()=>{
 assert.deepEqual(hrCasIdentity(hr({email:'Legacy@EXAMPLE.invalid',display_name:null,role:'admin',active:false})),{email:'Legacy@EXAMPLE.invalid',role:'admin',active:false,displayName:null});
 assert.equal(hrCasIdentity(hr({display_name:' 원래 이름 '})).displayName,' 원래 이름 ');
});
test('Global access source guard: changed HR rows use atomic filtered UPDATE or new INSERT, never overwrite-on-conflict',()=>{
 const source=readFileSync(new URL('../app/settings/GlobalAccessAdmin.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(source,/from\('authorized_users'\)\.upsert/);
 assert.match(source,/\.update\(\{\.\.\.plan\.hr,email:expected\.email\}\)\.eq\('email',expected\.email\)\.eq\('role',expected\.role\)\.eq\('active',expected\.active\)/);
 assert.match(source,/expected\.displayName===null\?query\.is\('display_name',null\):query\.eq\('display_name',expected\.displayName\)/);
 assert.match(source,/query\.select\([^\n]+\)\.maybeSingle\(\)/);
 assert.match(source,/if\(!data\)throw Object\.assign\(new Error\('다른 창에서 HR 권한/);
 assert.match(source,/from\('authorized_users'\)\.insert\(plan\.hr\)/);
 assert.match(source,/error\.code==='23505'/);
});
