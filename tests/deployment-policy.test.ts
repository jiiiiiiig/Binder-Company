import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {pendingReviews,DEMO_CHECKS,PRODUCTION_CHECKS,assertWorkerIsolation,assertDemoReceipt} from '../build/deployment-policy.mjs';
import {preparePublicAssets,checkedAssetPath} from '../build/public-assets.mjs';
import {sourceContentDigest} from '../build/isolation-config.mjs';
test('code provenance is stable across Windows and Linux line endings and preserves binary differences',()=>{
 assert.equal(sourceContentDigest('app/test.ts',Buffer.from('line1\r\nline2\r\n')),sourceContentDigest('app/test.ts',Buffer.from('line1\nline2\n')));
 assert.notEqual(sourceContentDigest('file.xlsx',Buffer.from([13,10])),sourceContentDigest('file.xlsx',Buffer.from([10])));
});
test('all approval fields and the new demo project receipt must be explicit',()=>{
 const config={origin:'https://demo.example.invalid',projectRef:'d'.repeat(20)};
 assert.equal(pendingReviews('production',config,{},{}).length,PRODUCTION_CHECKS.length);
 const demo={...config,...Object.fromEntries(DEMO_CHECKS.map(key=>[key,true])),intendedAudience:'authenticated-reviewers'};
 assert.deepEqual(pendingReviews('demo',config,demo,{}),[]);
 assert.ok(pendingReviews('demo',config,{...demo,projectRef:'p'.repeat(20)},{}).includes('demoTargetReceiptMismatch'));
 assert.ok(pendingReviews('demo',config,{...demo,newProjectCreationConfirmed:false},{}).length);
});
test('generated workers cannot contain cross-project data bindings or route mutations',()=>{
 const entry={workerName:'binder-demo'},worker={name:'binder-demo',assets:{binding:'ASSETS',run_worker_first:true},durable_objects:{bindings:[]},queues:{producers:[],consumers:[]}};
 assert.doesNotThrow(()=>assertWorkerIsolation(worker,entry));
 for(const field of ['services','r2_buckets','d1_databases','kv_namespaces','routes','send_email'])assert.throws(()=>assertWorkerIsolation({...worker,[field]:[{}]},entry));
 assert.throws(()=>assertWorkerIsolation({...worker,name:'binder'},entry));
 assert.throws(()=>assertWorkerIsolation({...worker,assets:{run_worker_first:false}},entry));
 assert.throws(()=>assertWorkerIsolation({...worker,vars:{SECRET:'SYNTHETIC'}},entry));
});
test('version-only demo receipts cannot authorize promotion',()=>{
 const manifest={sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(64)};
 const receipt={...manifest,environment:'demo',githubRunId:'123',versionVerified:true,authorizationVerified:true,storageVerified:true,verified:true};
 assert.doesNotThrow(()=>assertDemoReceipt(receipt,manifest,'123'));
 for(const field of ['versionVerified','authorizationVerified','storageVerified','verified'])assert.throws(()=>assertDemoReceipt({...receipt,[field]:false},manifest,'123'));
 assert.throws(()=>assertDemoReceipt(receipt,{...manifest,sourceTree:'c'.repeat(64)},'123'));
});
test('only approved asset digests are copied; retired contents are not read and unsafe paths are rejected',async()=>{
 const root=await mkdtemp(join(tmpdir(),'binder-assets-'));
 try{
  await mkdir(join(root,'public'));await writeFile(join(root,'public/clean.svg'),'<svg/>');await mkdir(join(root,'public/retired.xlsx'));await writeFile(join(root,'public/unreviewed.png'),'SYNTHETIC');
  const digest=createHash('sha256').update('<svg/>').digest('hex');
  const result=await preparePublicAssets(root,join(root,'out'),{'clean.svg':digest},['retired.xlsx']);
  assert.deepEqual(result.copied,['clean.svg']);assert.deepEqual(result.excluded,['public/retired.xlsx']);assert.deepEqual(result.withheld,['public/unreviewed.png']);assert.equal(await readFile(join(root,'out/clean.svg'),'utf8'),'<svg/>');
  await assert.rejects(preparePublicAssets(root,join(root,'bad'),{'clean.svg':'f'.repeat(64)},[]));
  for(const name of ['../escape','/root','C:\\escape','a/../b','a//b'])assert.throws(()=>checkedAssetPath(name));
 }finally{assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep));await rm(root,{recursive:true,force:true});}
});
