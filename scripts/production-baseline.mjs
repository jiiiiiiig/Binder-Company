import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {sha256} from '../build/release-flow.mjs';
import {loadCompanyTarget} from '../build/company-targets.mjs';
import {assertBootstrapBaseline} from '../build/bootstrap-baseline.mjs';
const ensure=value=>{if(!value)throw new Error('Baseline scope rejected');};
const json=async path=>JSON.parse(await readFile(path,'utf8'));
try{
 const [mode,path,approvalPath,bootstrapProofPath,bootstrapSourcePath]=process.argv.slice(2);ensure(['capture','confirm'].includes(mode)&&process.env.GITHUB_ACTIONS!=='true');
 const target=process.env.BINDER_ENVIRONMENT||'production';ensure(['demo','production'].includes(target));
 const site=await loadCompanyTarget(process.cwd(),process.env.BINDER_SITE,target),entry=site.entry,home=resolve(site.ledgerDirectory),accountId=process.env.CLOUDFLARE_ACCOUNT_ID;ensure(entry?.origin&&entry.projectRef&&entry.workerName&&/^[a-f0-9]{32}$/.test(accountId||'')&&process.env.CLOUDFLARE_API_TOKEN);
 const origin=new URL(entry.origin);ensure(origin.protocol==='https:'&&origin.origin===entry.origin&&!origin.username&&!origin.password&&/^[a-z0-9]{20}$/.test(entry.projectRef)&&/^binder(?:-[a-z0-9-]+)?$/.test(entry.workerName));
 const current=async()=>{const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${entry.workerName}/deployments`,{headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN},redirect:'error'});const data=await response.json();ensure(response.ok&&data.success);const latest=[...(data.result.deployments||[])].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];ensure(latest?.versions?.length===1&&latest.versions[0].percentage===100);return latest.versions[0].version_id;};
 if(mode==='capture'){
  const metadata={schemaVersion:1,environment:target,...(!site.primary?{siteId:site.siteId}:{}),accountId,worker:entry.workerName,origin:entry.origin,projectRef:entry.projectRef,versionId:await current(),capturedAt:new Date().toISOString(),sourceVersionKnown:false};
  ensure(/^[a-f0-9-]{36}$/.test(metadata.versionId));const baselineId=sha256(JSON.stringify(metadata));await mkdir(resolve(home,'baselines'),{recursive:true});await writeFile(resolve(home,'baselines',baselineId+'.json'),JSON.stringify({kind:'provider-baseline',metadata,baselineId,confirmed:false},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({captured:true,baselineId,providerVersionId:metadata.versionId,operatingApplicationOrDataRead:false,externalMutationPerformed:false,requiresExplicitBaselineApproval:true,sourceVersionKnown:false}));
 }else{
  ensure(path&&approvalPath);const record=await json(path),approval=await json(approvalPath),meta=record.metadata;
  ensure(record.kind==='provider-baseline'&&record.confirmed===false&&record.baselineId===sha256(JSON.stringify(meta))&&meta.environment===target&&meta.accountId===accountId&&meta.worker===entry.workerName&&meta.origin===entry.origin&&meta.projectRef===entry.projectRef);
  ensure((meta.siteId??null)===(site.primary?null:site.siteId));
  ensure(approval.approved===true&&approval.operation==='adopt-'+target+'-baseline'&&approval.baselineId===record.baselineId&&approval.databaseCompatibilityReviewed===true&&approval.freeOnly===true&&approval.maximumAdditionalCost===0&&Date.parse(approval.expiresAt)>Date.now());
  if(bootstrapProofPath||bootstrapSourcePath){
   ensure(target==='production'&&bootstrapProofPath&&bootstrapSourcePath);
   record.bootstrapProvenance=assertBootstrapBaseline({metadata:meta,approval,proof:await json(bootstrapProofPath),source:await readFile(bootstrapSourcePath,'utf8'),primary:site.primary});
  }else ensure(approval.legacySourceVersionUnknownAccepted===true);
  const pointer=resolve(home,'current-'+target+'.json');try{await readFile(pointer);ensure(false);}catch(error){if(error.code!=='ENOENT')throw error;}
  ensure(await current()===meta.versionId);record.confirmed=true;record.confirmedAt=new Date().toISOString();await mkdir(resolve(home,'records'),{recursive:true});await writeFile(resolve(home,'records',record.baselineId+'.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  await writeFile(pointer+'.pending',JSON.stringify({releaseId:record.baselineId})+'\n',{flag:'wx'});await rename(pointer+'.pending',pointer);
  console.log(JSON.stringify({recorded:true,baselineId:record.baselineId,sourceVersionKnown:false,operatingApplicationOrDataRead:false,externalMutationPerformed:false}));
 }
}catch{console.log(JSON.stringify({passed:false,errorType:'production-baseline-not-recorded',rawOutputWithheld:true,externalMutationPerformed:false}));process.exitCode=1;}
