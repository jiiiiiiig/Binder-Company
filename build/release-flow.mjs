import { createHash } from 'node:crypto';
const reject=()=>{throw new Error('Release approval or version boundary rejected');};
export const sha256=data=>createHash('sha256').update(data).digest('hex');
export function releaseId(record){const {releaseId,...content}=record;void releaseId;return sha256(JSON.stringify(content));}
export function assertCandidate(candidate){
 if(!candidate||candidate.schemaVersion!==1||!['demo','production'].includes(candidate.environment)||!['deploy','rollback'].includes(candidate.operation)||candidate.releaseId!==releaseId(candidate))reject();
 if(candidate.siteId&&(candidate.environment!=='production'||!/^[a-z][a-z0-9-]{0,39}$/.test(candidate.siteId)))reject();
 const legacy=candidate.operation==='rollback'&&candidate.legacyBaseline===true;
 for(const key of ['sourceTree','templateSha256','artifactSha256'])if(legacy?candidate[key]!==null:!/^[a-f0-9]{64}$/.test(candidate[key]||''))reject();
 if(!/^[a-f0-9]{64}$/.test(candidate.migrationSetSha256||''))reject();
 if(legacy?candidate.sourceCommit!==null:!/^[a-f0-9]{40}$/.test(candidate.sourceCommit||''))reject();
 let origin;try{origin=new URL(candidate.origin);}catch{reject();}
 if(!/^binder(?:-[a-z0-9-]+)?$/.test(candidate.worker)||origin.protocol!=='https:'||origin.origin!==candidate.origin||origin.username||origin.password||! /^[a-z0-9]{20}$/.test(candidate.projectRef||'')||! /^[a-f0-9]{32}$/.test(candidate.accountId||''))reject();
 if(candidate.operation==='rollback'&&!/^[a-f0-9-]{36}$/.test(candidate.versionId||''))reject();
 if(candidate.operation==='deploy'&&(!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(candidate.sourceBranch||'')||/\.\.|\/\//.test(candidate.sourceBranch)||['main','master','HEAD'].includes(candidate.sourceBranch)))reject();
 return candidate;
}
export function demoApproval(candidate,authorization,now=Date.now()){
 assertCandidate(candidate);
 if(candidate.environment!=='demo'||candidate.operation!=='deploy'||authorization?.approved!==true||authorization.automaticDemoDeployments!==true||authorization.productionAutomatic!==false||authorization.freeOnly!==true||authorization.maximumAdditionalCost!==0||!authorization.authorizationSource||!Number.isFinite(Date.parse(authorization.issuedAt))||Date.parse(authorization.issuedAt)>now||!Number.isFinite(Date.parse(authorization.expiresAt))||Date.parse(authorization.expiresAt)<=now||Date.parse(authorization.expiresAt)-Date.parse(authorization.issuedAt)>7*86400000)reject();
 for(const key of ['accountId','worker','origin','projectRef','sourceBranch'])if(authorization[key]!==candidate[key])reject();
 return {approved:true,releaseId:candidate.releaseId,environment:'demo',operation:'deploy',freeOnly:true,maximumAdditionalCost:0,expiresAt:authorization.expiresAt,standingAuthorizationSha256:sha256(JSON.stringify(authorization))};
}
export function assertReleaseApproval(candidate,approval,now=Date.now()){
 assertCandidate(candidate);
 if(approval?.approved!==true||approval.releaseId!==candidate.releaseId||approval.environment!==candidate.environment||approval.operation!==candidate.operation||approval.freeOnly!==true||approval.maximumAdditionalCost!==0||!Number.isFinite(Date.parse(approval.expiresAt))||Date.parse(approval.expiresAt)<=now)reject();
 if(candidate.environment==='production'&&(approval.productionPromotionApproved!==true||approval.expectedCurrentReleaseId!==candidate.previousReleaseId))reject();
 if(candidate.operation==='rollback'&&(approval.applicationRollbackOnly!==true||approval.databaseCompatibilityReviewed!==true))reject();
 if(candidate.legacyBaseline===true&&approval.legacySourceVersionUnknownAccepted!==true)reject();
}
export function assertFreeTier(candidate,proof,now=Date.now()){
 if(candidate.siteId&&(proof?.siteId!==candidate.siteId||proof.projectRef!==candidate.projectRef||proof.origin!==candidate.origin))reject();
 if(proof?.environment!==candidate.environment||proof.accountId!==candidate.accountId||proof.workersPlan!=='Free'||proof.supabasePlan!=='Free'||proof.providerUiVerified!==true||proof.paidOptionsEnabled!==false||proof.githubActionsWillRun!==false||!Number.isFinite(Date.parse(proof.checkedAt))||now-Date.parse(proof.checkedAt)>86400000||now<Date.parse(proof.checkedAt))reject();
}
export function assertSchemaReview(candidate,proof){
 if(proof?.environment!==candidate.environment||proof.projectRef!==candidate.projectRef||proof.migrationSetSha256!==candidate.migrationSetSha256||proof.reviewed!==true||proof.automaticDatabaseChanges!==false)reject();
 if(candidate.environment==='demo'&&proof.syntheticOnly!==true)reject();
 if(candidate.operation==='rollback'&&proof.rollbackApplicationCompatible!==true)reject();
}
export function assertPromotion(candidate,demo,previous){
 if(candidate.environment!=='production')return;
 if(!previous||previous.releaseId!==candidate.previousReleaseId||previous.environment!=='production'||previous.worker!==candidate.worker||previous.origin!==candidate.origin||previous.projectRef!==candidate.projectRef||!previous.versionId||previous.verified!==true)reject();
 if(candidate.operation==='rollback')return;
 if(demo?.environment!=='demo'||demo.verificationContext!=='reviewed-local-release'||demo.versionVerified!==true||demo.authorizationVerified!==true||demo.storageVerified!==true||demo.verified!==true)reject();
 for(const field of ['sourceCommit','sourceTree','templateSha256','migrationSetSha256'])if(candidate[field]!==demo[field])reject();
 if(candidate.projectRef===demo.projectRef||candidate.origin===demo.origin||candidate.worker===demo.worker)reject();
}
export function executionConfig(config,entry,serverDirectory,clientDirectory){
 if(config.name!==entry.workerName||config.main!=='index.js'||config.no_bundle!==true||config.assets?.directory!=='../client'||config.build?.command||config.legacy_env!==true&&config.legacy_env!==undefined)reject();
 const output={...config,main:serverDirectory+'/index.js',assets:{...config.assets,directory:clientDirectory}};
 delete output.legacy_env;
 return output;
}
