import assert from 'node:assert/strict';
import test from 'node:test';
import { assertCandidate,assertFreeTier,assertPromotion,assertReleaseApproval,assertSchemaReview,demoApproval,executionConfig,releaseId } from '../build/release-flow.mjs';
const now=Date.parse('2026-11-03T00:00:00Z');
const candidate=(extra:Record<string,unknown>={})=>{const data={schemaVersion:1,operation:'deploy',environment:'production',sourceBranch:'security/review',sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(64),templateSha256:'c'.repeat(64),migrationSetSha256:'d'.repeat(64),artifactSha256:'e'.repeat(64),worker:'binder',origin:'https://operating.example.invalid',projectRef:'p'.repeat(20),accountId:'1'.repeat(32),previousReleaseId:'previous',...extra};return {...data,releaseId:releaseId(data)};};
test('production is pinned to an approved version, current baseline, form and verified demo',()=>{
 const next=candidate(),previous={releaseId:'previous',environment:'production',worker:next.worker,origin:next.origin,projectRef:next.projectRef,versionId:'1'.repeat(36),verified:true};
 const demo={...next,environment:'demo',worker:'binder-demo',origin:'https://demo.example.invalid',projectRef:'q'.repeat(20),verificationContext:'reviewed-local-release',versionVerified:true,authorizationVerified:true,storageVerified:true,verified:true};
 assert.doesNotThrow(()=>assertPromotion(next,demo,previous));
 for(const field of ['sourceCommit','sourceTree','templateSha256','migrationSetSha256','projectRef'])assert.throws(()=>assertPromotion(next,{...demo,[field]:next[field as keyof typeof next]===(demo as Record<string,unknown>)[field]?'f'.repeat(64):next[field as keyof typeof next]},previous));
 assert.throws(()=>assertPromotion(next,{...demo,verificationContext:'approved-local-demo'},previous));assert.throws(()=>assertPromotion(next,demo,null));
 assert.throws(()=>assertPromotion(next,demo,{...previous,releaseId:'changed'}));
});
test('free-only scope, expiration and explicit production approval are mandatory',()=>{
 const next=candidate(),approval={approved:true,releaseId:next.releaseId,environment:'production',operation:'deploy',freeOnly:true,maximumAdditionalCost:0,expiresAt:'2026-11-04T00:00:00Z',productionPromotionApproved:true,expectedCurrentReleaseId:'previous'};
 assert.doesNotThrow(()=>assertReleaseApproval(next,approval,now));
 for(const patch of [{approved:false},{environment:'demo'},{releaseId:'other'},{maximumAdditionalCost:1},{productionPromotionApproved:false},{expectedCurrentReleaseId:'other'},{expiresAt:'2026-11-02T00:00:00Z'}])assert.throws(()=>assertReleaseApproval(next,{...approval,...patch},now));
 assert.throws(()=>assertCandidate({...next,templateSha256:'f'.repeat(64)}));
 const cost={environment:'production',accountId:next.accountId,workersPlan:'Free',supabasePlan:'Free',providerUiVerified:true,paidOptionsEnabled:false,githubActionsWillRun:false,checkedAt:'2026-11-03T00:00:00Z'};
 assert.doesNotThrow(()=>assertFreeTier(next,cost,now));for(const patch of [{workersPlan:'Paid'},{supabasePlan:'Pro'},{githubActionsWillRun:true},{accountId:'other'},{checkedAt:'2026-11-01T00:00:00Z'}])assert.throws(()=>assertFreeTier(next,{...cost,...patch},now));
});

test('a separate company requires its own free-plan proof, not the primary company receipt',()=>{
 const next=candidate({siteId:'secondary',worker:'binder-secondary',projectRef:'s'.repeat(20)});
 const cost={environment:'production',accountId:next.accountId,workersPlan:'Free',supabasePlan:'Free',providerUiVerified:true,paidOptionsEnabled:false,githubActionsWillRun:false,checkedAt:'2026-11-03T00:00:00Z'};
 assert.throws(()=>assertFreeTier(next,cost,now));
 const scoped={...cost,siteId:'secondary',projectRef:next.projectRef,origin:next.origin};
 assert.doesNotThrow(()=>assertFreeTier(next,scoped,now));
 for(const patch of [{siteId:'company'},{projectRef:'p'.repeat(20)},{origin:'https://other.example.invalid'}])assert.throws(()=>assertFreeTier(next,{...scoped,...patch},now));
});
test('rollback uses an immutable known app version and separately reviewed DB compatibility',()=>{
 const rollback=candidate({operation:'rollback',versionId:'12345678-1234-1234-1234-123456789abc'}),approval={approved:true,releaseId:rollback.releaseId,environment:'production',operation:'rollback',freeOnly:true,maximumAdditionalCost:0,expiresAt:'2026-11-04T00:00:00Z',productionPromotionApproved:true,expectedCurrentReleaseId:'previous',applicationRollbackOnly:true,databaseCompatibilityReviewed:true};
 assert.doesNotThrow(()=>assertReleaseApproval(rollback,approval,now));assert.throws(()=>assertReleaseApproval(rollback,{...approval,databaseCompatibilityReviewed:false},now));
 const schema={environment:'production',projectRef:rollback.projectRef,migrationSetSha256:rollback.migrationSetSha256,reviewed:true,automaticDatabaseChanges:false,rollbackApplicationCompatible:true};
 assert.doesNotThrow(()=>assertSchemaReview(rollback,schema));assert.throws(()=>assertSchemaReview(rollback,{...schema,migrationSetSha256:'0'.repeat(64)}));assert.throws(()=>assertSchemaReview(rollback,{...schema,rollbackApplicationCompatible:false}));
});
test('execution adapter keeps the reviewed entry/assets and never changes the Worker',()=>{
 const config={name:'binder-demo',main:'index.js',no_bundle:true,legacy_env:true,assets:{binding:'ASSETS',directory:'../client',run_worker_first:true}},before=JSON.stringify(config);
 const output=executionConfig(config,{workerName:'binder-demo'},'/reviewed/server','/reviewed/client');assert.equal(output.legacy_env,undefined);assert.equal(output.main,'/reviewed/server/index.js');assert.equal(output.assets.directory,'/reviewed/client');assert.equal(JSON.stringify(config),before);
 assert.throws(()=>executionConfig({...config,main:'other.js'},{workerName:'binder-demo'},'/reviewed/server','/reviewed/client'));assert.throws(()=>executionConfig(config,{workerName:'binder'},'/reviewed/server','/reviewed/client'));
});
test('provider-only initial baselines remain source-unknown and require an extra rollback approval',()=>{
 const legacy=candidate({operation:'rollback',legacyBaseline:true,sourceCommit:null,sourceTree:null,templateSha256:null,artifactSha256:null,versionId:'12345678-1234-1234-1234-123456789abc'});
 const approval={approved:true,releaseId:legacy.releaseId,environment:'production',operation:'rollback',freeOnly:true,maximumAdditionalCost:0,expiresAt:'2026-11-04T00:00:00Z',productionPromotionApproved:true,expectedCurrentReleaseId:'previous',applicationRollbackOnly:true,databaseCompatibilityReviewed:true};
 assert.throws(()=>assertReleaseApproval(legacy,approval,now));assert.doesNotThrow(()=>assertReleaseApproval(legacy,{...approval,legacySourceVersionUnknownAccepted:true},now));
 assert.throws(()=>assertCandidate({...legacy,sourceCommit:'f'.repeat(40)}));
});
test('standing demo authorization cannot deploy production, roll back, spend money or change targets',()=>{
 const next=candidate({environment:'demo',worker:'binder-demo',origin:'https://demo.example.invalid',projectRef:'q'.repeat(20)});
 const authorization={approved:true,automaticDemoDeployments:true,productionAutomatic:false,freeOnly:true,maximumAdditionalCost:0,authorizationSource:'synthetic user approval',issuedAt:'2026-11-03T00:00:00Z',expiresAt:'2026-11-09T00:00:00Z',accountId:next.accountId,worker:next.worker,origin:next.origin,projectRef:next.projectRef,sourceBranch:next.sourceBranch};
 const approved=demoApproval(next,authorization,now);assert.doesNotThrow(()=>assertReleaseApproval(next,approved,now));
 assert.throws(()=>demoApproval(candidate(),authorization,now));
 for(const patch of [{approved:false},{maximumAdditionalCost:1},{worker:'binder'},{sourceBranch:'main'},{productionAutomatic:true},{expiresAt:'2026-12-01T00:00:00Z'}])assert.throws(()=>demoApproval(next,{...authorization,...patch},now));
 assert.throws(()=>demoApproval(candidate({...next,operation:'rollback',versionId:'12345678-1234-1234-1234-123456789abc'}),authorization,now));
});
