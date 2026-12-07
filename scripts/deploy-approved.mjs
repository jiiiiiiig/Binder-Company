import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync,execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {sourceTreeHash} from '../build/isolation-config.mjs';
import {checkArtifact} from './check-artifact.mjs';
import {assertDemoReceipt,assertWorkerIsolation,pendingReviews} from '../build/deployment-policy.mjs';
import {loadCompanyTarget} from '../build/company-targets.mjs';
try {
 const target=process.env.BINDER_ENVIRONMENT;
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.BINDER_APPROVED_DEPLOYMENT!==target||!['demo','production'].includes(target))throw new Error('Explicit approved workflow required');
 const manifest=await checkArtifact();
 if(!manifest.releaseReady||manifest.environment!==target)throw new Error('Unreviewed assets or target mismatch');
 const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
 if(execFileSync('git',['status','--porcelain'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim())throw new Error('Clean committed source required');
 if(manifest.sourceCommit!==commit||manifest.sourceTree!==await sourceTreeHash())throw new Error('Source changed after build');
 if(target==='production'){
  const receipt=JSON.parse(await readFile('work/demo-receipt.json','utf8'));
  assertDemoReceipt(receipt,manifest,process.env.GITHUB_RUN_ID);
 }
 const config=JSON.parse(await readFile('dist/server/wrangler.json','utf8'));
 const site=await loadCompanyTarget(process.cwd(),process.env.BINDER_SITE,target),registry=site.registry;
 if(!site.primary)throw new Error('Additional companies require the reviewed local release flow');
 assertWorkerIsolation(config,registry[target]);
 if(manifest.appOrigin!==registry[target].origin||manifest.projectRef!==registry[target].projectRef)throw new Error('Pinned deployment mismatch');
 const demo=JSON.parse(await readFile('config/demo-readiness.json','utf8')),production=JSON.parse(await readFile('config/rollout-review.json','utf8'));
 if(pendingReviews(target,{origin:manifest.appOrigin,projectRef:manifest.projectRef},demo,production).length)throw new Error('Required reviews are incomplete');
 const wrangler=JSON.parse(await readFile('node_modules/wrangler/package.json','utf8'));
 const result=spawnSync(process.execPath,[resolve('node_modules/wrangler',wrangler.bin.wrangler),'deploy','--config','dist/server/wrangler.json'],{encoding:'utf8',maxBuffer:4*1024*1024,env:{...process.env,WRANGLER_WRITE_LOGS:'false'}});
 if(result.status!==0)throw new Error('Deployment failed; raw output withheld');
 const response=await fetch(`${registry[target].origin}/__binder/release`,{redirect:'error',cache:'no-store'});
 if(!response.ok)throw new Error('Version probe failed');
 const deployed=await response.json();
 if(deployed.environment!==target||deployed.sourceCommit!==commit||deployed.sourceTree!==manifest.sourceTree)throw new Error('Version probe mismatch');
 if(target==='demo')await writeFile('work/demo-deploy-receipt.json',JSON.stringify({...deployed,versionVerified:true,authorizationVerified:false,storageVerified:false,verified:false,githubRunId:process.env.GITHUB_RUN_ID}));
 console.log(JSON.stringify({deployed:true,environment:target,sourceCommit:commit,sourceTree:manifest.sourceTree}));
}catch {console.error('Deployment gate rejected or failed; original output withheld. No database migration is executed by this command.');process.exit(1);}
