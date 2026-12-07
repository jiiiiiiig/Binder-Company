import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectCompanyTarget} from '../build/company-targets.mjs';
import {validateEnvironment,createIsolatedFetch,securityHeaders} from '../app/environment.mjs';
import {pendingReviews,PRODUCTION_CHECKS} from '../build/deployment-policy.mjs';

const registry={
 demo:{origin:'https://demo.example.invalid',projectRef:'d'.repeat(20),workerName:'binder-demo'},
 preview:{origin:'',projectRef:'',workerName:'binder-preview'},
 production:{origin:'https://safe.example.invalid',projectRef:'a'.repeat(20),workerName:'binder'},
};
const companies={primarySite:'company',production:{secondary:{origin:'https://binder.example.invalid',projectRef:'s'.repeat(20),workerName:'binder-secondary',customDomain:'binder.example.invalid'}}};
const input=(entry:any)=>({target:'production',origin:entry.origin,supabaseUrl:`https://${entry.projectRef}.supabase.co`,publishableKey:'sb_publishable_EXAMPLE_KEY_ONLY',sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(64)});

test('company builds and deployment ledgers are isolated while the demo remains shared code only',()=>{
 const safe=selectCompanyTarget(registry,companies,undefined,'production');
 const ss=selectCompanyTarget(registry,companies,'secondary','production');
 assert.equal(safe.entry.projectRef,registry.production.projectRef);
 assert.equal(ss.entry.projectRef,companies.production.secondary.projectRef);
 assert.notEqual(safe.ledgerDirectory,ss.ledgerDirectory);
 assert.notEqual(safe.reviewPath,ss.reviewPath);
 const first=validateEnvironment(input(safe.entry),safe.registry),second=validateEnvironment(input(ss.entry),ss.registry);
 assert.equal(first.sourceCommit,second.sourceCommit);
 assert.equal(first.sourceTree,second.sourceTree);
 assert.throws(()=>validateEnvironment(input(safe.entry),ss.registry));
 assert.throws(()=>validateEnvironment(input(ss.entry),safe.registry));
 let calls=0;const transport=createIsolatedFetch(second,async()=>{calls++;return new Response();});
 assert.throws(()=>transport(`${first.supabaseUrl}/rest/v1/app_state`));
 assert.equal(calls,0);
 assert.ok(!securityHeaders(second)['Content-Security-Policy'].includes(first.projectRef));
 assert.throws(()=>selectCompanyTarget(registry,companies,'secondary','demo'));
 assert.equal(selectCompanyTarget(registry,companies,undefined,'demo').entry.projectRef,registry.demo.projectRef);
});

test('missing new company settings and unknown selections never fall back to Primary company',()=>{
 for(const site of ['','unknown','../company'])assert.throws(()=>selectCompanyTarget(registry,companies,site,'production'));
 const pending={...companies,production:{secondary:{...companies.production.secondary,projectRef:''}}};
 assert.throws(()=>selectCompanyTarget(registry,pending,'secondary','production'));
 assert.equal(selectCompanyTarget(registry,pending,undefined,'demo').entry.projectRef,registry.demo.projectRef);
 for(const field of ['origin','projectRef','workerName']){
  for(const other of [registry.production,registry.demo]){
   const conflict={...companies,production:{secondary:{...companies.production.secondary,[field]:other[field as keyof typeof other]}}};
   assert.throws(()=>selectCompanyTarget(registry,conflict,'secondary','production'));
  }
 }
 assert.throws(()=>selectCompanyTarget(registry,{...companies,production:{secondary:{...companies.production.secondary,customDomain:'other.example.invalid'}}},'secondary','production'));
});

test('Primary company readiness cannot certify another company deployment',()=>{
 const entry={...companies.production.secondary,siteId:'secondary'};
 const checks=Object.fromEntries(PRODUCTION_CHECKS.map(name=>[name,true]));
 assert.ok(pendingReviews('production',entry,{},checks).includes('productionTargetReceiptMismatch'));
 assert.deepEqual(pendingReviews('production',entry,{},{...checks,...entry}),[]);
 for(const patch of [{siteId:'company'},{projectRef:registry.production.projectRef},{origin:registry.production.origin}]){
  assert.ok(pendingReviews('production',entry,{},{...checks,...entry,...patch}).includes('productionTargetReceiptMismatch'));
 }
});

test('handoff registries are empty and hosted builds remain closed until company setup',()=>{
 const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
 const targets=read('config/environment-targets.json'),companies=read('config/company-targets.json');
 assert.equal(selectCompanyTarget(targets,companies,undefined,'local').entry,null);
 for(const target of ['demo','preview','production']){const entry=targets[target];assert.equal(entry.origin,'');assert.equal(entry.projectRef,'');assert.equal(entry.workerName,'');}
 assert.throws(()=>selectCompanyTarget(targets,companies,undefined,'production'));
 for(const review of ['config/demo-readiness.json','config/rollout-review.json'])assert.ok(Object.values(read(review)).some(value=>value===false));
 for(const field of ['origin','workerName','projectRef'])assert.throws(()=>selectCompanyTarget({...targets,production:{...targets.production,[field]:'incomplete'}},companies,undefined,'local'));
});
