export const DEMO_CHECKS=['newProjectCreationConfirmed','syntheticDataOnlyConfirmed','authConfigurationReviewed','databasePoliciesReviewed','privateStorageReviewed'];
export const PRODUCTION_CHECKS=['browserPreservationReviewed','ownerProvisioningReviewed','payrollExceptionMappingReviewed','migrationLineageReviewed','authorizationApiVerificationReviewed'];
export function pendingReviews(target,config,demo,production) {
 if(target==='demo'||target==='preview'){
  const checks=DEMO_CHECKS.filter(name=>demo?.[name]!==true);
  if(demo?.projectRef!==config.projectRef||demo?.origin!==config.origin)checks.push('demoTargetReceiptMismatch');
  if(demo?.intendedAudience!=='authenticated-reviewers')checks.push('demoAudienceUnconfirmed');
  return checks;
 }
 const checks=PRODUCTION_CHECKS.filter(name=>production?.[name]!==true);
 if(config.siteId&&(production?.siteId!==config.siteId||production?.projectRef!==config.projectRef||production?.origin!==config.origin))checks.push('productionTargetReceiptMismatch');
 return checks;
}
export function assertWorkerIsolation(worker,entry) {
 if(worker.name!==entry.workerName||worker.assets?.binding!=='ASSETS'||worker.assets?.run_worker_first!==true)throw new Error('Worker target or asset guard mismatch');
 for(const name of ['services','r2_buckets','d1_databases','kv_namespaces','hyperdrive','dispatch_namespaces','workflows','vectorize','send_email','mtls_certificates','pipelines','vpc_services','vpc_networks','secrets_store_secrets','routes'])if(worker[name]?.length)throw new Error('Unapproved external binding');
 if(worker.durable_objects?.bindings?.length||worker.queues?.producers?.length||worker.queues?.consumers?.length||Object.keys(worker.vars||{}).length||Object.keys(worker.env||{}).length||worker.triggers?.crons?.length)throw new Error('Unapproved worker binding or schedule');
 if(worker.images?.binding)throw new Error('Image service is not part of the approved demo');
 const inspect=(node,path='')=>{if(!node||typeof node!=='object')return;for(const [key,value] of Object.entries(node)){const next=path?`${path}.${key}`:key;if(key==='binding'&&value&&!(next==='assets.binding'&&value==='ASSETS'))throw new Error('Unexpected worker binding');if(key==='bindings'&&Array.isArray(value)&&value.length)throw new Error('Unexpected worker binding group');inspect(value,next);}};inspect(worker);
 if(worker.route||worker.zone_id)throw new Error('Existing route mutation rejected');
}
export function assertDemoReceipt(receipt,manifest,runId) {
 if(receipt?.environment!=='demo'||receipt.sourceCommit!==manifest.sourceCommit||receipt.sourceTree!==manifest.sourceTree||receipt.githubRunId!==runId||receipt.versionVerified!==true||receipt.authorizationVerified!==true||receipt.storageVerified!==true||receipt.verified!==true)throw new Error('A matching security-verified demo receipt is required');
 for(const key of ['templateSha256','migrationSetSha256'])if(manifest[key]&&receipt[key]!==manifest[key])throw new Error('Demo workbook or migration version differs');
}
