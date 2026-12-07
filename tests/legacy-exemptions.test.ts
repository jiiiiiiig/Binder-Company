import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {PGlite} from '@electric-sql/pglite';
import {withLegacyInsuranceExemptions} from '../app/hr/legacy-exemptions.ts';
const migration=readFileSync(new URL('../supabase/migrations/20261110_legacy_exemption_bridge.sql',import.meta.url),'utf8');
const legacy="if emp->>'id'='QA-LEGACY' and regexp_replace(emp->>'name','\\s','','g')='예시가' and t in ('employment','accident') then continue; end if;";
const standard="if coalesce(emp->'insuranceExemptions','[]'::jsonb) ? t then continue; end if;";
const calculator=(clause:string)=>`create or replace function public.binder_hr_labor_amounts(p_expected_updated_at timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare emp jsonb;t text;state jsonb;output jsonb:='{}';active jsonb;
begin select payload into state from public.app_state where id=1;
for emp in select value from jsonb_array_elements(state->'employees') loop
 active:='[]';foreach t in array array['health','pension','employment','accident'] loop
 ${clause}
 active:=active||to_jsonb(t);
 end loop;output:=output||jsonb_build_object(emp->>'id',active);
end loop;return output;end;$$;`;
async function fixture(){const db=new PGlite();await db.exec(`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000001'::uuid$$;
create function public.binder_has_role(roles text[]) returns boolean language sql as $$select coalesce(current_setting('test.role',true),'')=any(roles)$$;
create table public.app_state(id integer primary key,payload jsonb,updated_at timestamptz);
grant usage on schema auth to anon,authenticated;grant execute on all functions in schema auth to anon,authenticated;
select set_config('test.role','admin',false);`);
await db.query('insert into app_state values(1,$1,$2)',[JSON.stringify({employees:[{id:'QA-LEGACY',name:'예 시 가',salaries:{'2026-01':0}},{id:'QA-OTHER',name:'예시나'}],projects:[{id:'keep'}]}),'2026-01-01T00:00:00Z']);return db;}
test('legacy eligibility survives the common calculator replacement without rewriting any business row',async()=>{
 const db=await fixture();try{
  await db.exec(calculator(legacy));const rowsBefore=JSON.stringify((await db.query('select to_jsonb(t) row from app_state t')).rows);
  const old=(await db.query('select binder_hr_labor_amounts($1) amounts',['2026-01-01'])).rows;
  const definitionBefore=(await db.query<{source:string}>("select pg_get_functiondef('public.binder_hr_labor_amounts(timestamptz)'::regprocedure) source")).rows[0].source;
  await db.exec(migration);assert.equal((await db.query<{source:string}>("select pg_get_functiondef('public.binder_hr_labor_amounts(timestamptz)'::regprocedure) source")).rows[0].source,definitionBefore);
  await db.exec(calculator(standard));await db.exec(migration);
  assert.deepEqual((await db.query('select binder_hr_labor_amounts($1) amounts',['2026-01-01'])).rows,old);assert.equal(JSON.stringify((await db.query('select to_jsonb(t) row from app_state t')).rows),rowsBefore);
  const cases=[['QA-LEGACY','예시가','employment',true],['QA-LEGACY','예 시 가','accident',true],['QA-OTHER','예시가','employment',false],['QA-LEGACY','다른이름','employment',false],['QA-LEGACY','예시가','pension',false]];
  for(const [id,name,type,expected] of cases)assert.equal((await db.query<{value:boolean}>('select binder_legacy_insurance_exempt_v1($1,$2,$3) value',[id,name,type])).rows[0].value,expected);
  await db.exec(migration);assert.deepEqual((await db.query('select binder_hr_labor_amounts($1) amounts',['2026-01-01'])).rows,old);
  await db.exec("update app_state set payload=jsonb_set(payload,'{employees,0,insuranceExemptions}','[]'::jsonb) where id=1");
  assert.deepEqual((await db.query<{amounts:Record<string,string[]>}>('select binder_hr_labor_amounts($1) amounts',['2026-01-01'])).rows[0].amounts['QA-LEGACY'],['health','pension','employment','accident']);
  assert.deepEqual((await db.query<{v:unknown}>('select binder_hr_legacy_exemptions_v1($1) v',['2026-01-01T00:00:00Z'])).rows[0].v,{});
 }finally{await db.close();}
});
test('legacy lookup requires the same state revision and HR management role; the private predicate is not an API',async()=>{
 const db=await fixture();try{
  await db.exec(calculator(legacy));await db.exec(migration);
  await db.exec('set role authenticated');const data=(await db.query<{value:unknown}>('select binder_hr_legacy_exemptions_v1($1) value',['2026-01-01T00:00:00Z'])).rows[0].value;
  assert.deepEqual(data,{'QA-LEGACY':{name:'예 시 가',types:['accident','employment']}});
  await assert.rejects(db.query('select binder_hr_legacy_exemptions_v1($1)',['2026-01-02']),error=>(error as {code:string}).code==='PT409');
  await assert.rejects(db.query("select binder_legacy_insurance_exempt_v1('QA-LEGACY','예시가','employment')"),error=>(error as {code:string}).code==='42501');
  await db.exec("reset role;select set_config('test.role','viewer',false);set role authenticated");await assert.rejects(db.query('select binder_hr_legacy_exemptions_v1($1)',['2026-01-01T00:00:00Z']),error=>(error as {code:string}).code==='42501');
  await db.exec('reset role;set role anon');await assert.rejects(db.query('select binder_hr_legacy_exemptions_v1($1)',['2026-01-01T00:00:00Z']),error=>(error as {code:string}).code==='42501');
 }finally{await db.close();}
});
test('fresh explicit settings need no legacy identity and an explicit empty list overrides the compatibility fallback',async()=>{
 const db=await fixture();try{
  await db.exec(calculator(standard));await db.exec(migration);assert.deepEqual((await db.query<{v:unknown}>('select binder_hr_legacy_exemptions_v1($1) v',['2026-01-01T00:00:00Z'])).rows[0].v,{});
  assert.equal((await db.query<{v:boolean}>("select binder_legacy_insurance_exempt_v1('QA-LEGACY','예시가','employment') v")).rows[0].v,false);
 }finally{await db.close();}
});
test('client snapshots preserve source data and explicit choices; mismatched identities and invalid types block hydration',()=>{
 const source={employees:[{id:'a',name:'예시가',salaries:{'2026-01':0}},{id:'b',name:'예시나',insuranceExemptions:[]}],projects:[{id:'keep'}]};const original=JSON.stringify(source);
 const result=withLegacyInsuranceExemptions(source,{a:{name:'예시가',types:['employment','accident']},b:{name:'예시나',types:['pension']}});
 assert.equal(JSON.stringify(source),original);assert.deepEqual(result.employees[0].insuranceExemptions,['employment','accident']);assert.deepEqual(result.employees[1].insuranceExemptions,[]);assert.equal(result.projects,source.projects);
 for(const invalid of [null,[],{unknown:{name:'예시가',types:['pension']}},{a:{name:'다른이름',types:['pension']}},{a:{name:'예시가',types:['wrong']}},{a:{name:'예시가',types:['pension','pension']}}])assert.throws(()=>withLegacyInsuranceExemptions(source,invalid));
});
