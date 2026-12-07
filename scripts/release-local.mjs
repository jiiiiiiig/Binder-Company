import {readFile,readdir,mkdir,writeFile,cp,rename,lstat} from 'node:fs/promises';
import {execFileSync,spawnSync} from 'node:child_process';
import {resolve,relative,isAbsolute,dirname,delimiter} from 'node:path';
import {checkArtifact} from './check-artifact.mjs';
import {sourceTreeHash} from '../build/isolation-config.mjs';
import {assertWorkerIsolation,pendingReviews} from '../build/deployment-policy.mjs';
import {sha256,releaseId,assertCandidate,assertReleaseApproval,assertFreeTier,assertSchemaReview,assertPromotion,executionConfig,demoApproval} from '../build/release-flow.mjs';
import {validateEnvironment} from '../app/environment.mjs';
import {verifyDemoBoundary,validateDemoProbeInputs,DEMO_USERS} from './demo-boundary-probe.mjs';
import {preserveProduction} from '../build/backup-gate.mjs';
import {loadCompanyTarget} from '../build/company-targets.mjs';
const root=process.cwd();
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const ensure=value=>{if(!value)throw new Error('Reviewed local release stopped');};
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
let phase='arguments',externallyChanged=false,externalMutationAttempted=false;
try{
 const [action,...args]=process.argv.slice(2),options={};
 ensure(['prepare','execute'].includes(action)&&args.length%2===0&&process.env.GITHUB_ACTIONS!=='true');
 for(let i=0;i<args.length;i+=2){ensure(/^--[a-z-]+$/.test(args[i])&&!Object.hasOwn(options,args[i].slice(2)));options[args[i].slice(2)]=args[i+1];}
 const selectedTarget=action==='prepare'?options.environment:(await json(options.candidate)).environment;
 const site=await loadCompanyTarget(root,options.site,selectedTarget),registry=site.registry,home=resolve(root,site.ledgerDirectory),demoHome=resolve(root,'work/releases');
 const readRecord=async(id,directory=home)=>{ensure(/^[a-f0-9]{64}$/.test(id||''));const record=await json(resolve(directory,'records',id+'.json'));if(record.kind==='provider-baseline'){ensure(record.confirmed===true&&record.baselineId===id&&sha256(JSON.stringify(record.metadata))===id&&/^[a-f0-9-]{36}$/.test(record.metadata.versionId||''));return {baseline:true,candidate:{...record.metadata,releaseId:id,sourceCommit:null,sourceTree:null,templateSha256:null,migrationSetSha256:null,artifactSha256:null},versionId:record.metadata.versionId,verified:true};}assertCandidate(record.candidate);ensure(record.verified===true&&record.candidate.releaseId===id&&/^[a-f0-9-]{36}$/.test(record.versionId||''));return record;};
 const current=async target=>{try{const directory=target==='demo'?demoHome:home,pointer=await json(resolve(directory,'current-'+target+'.json'));return await readRecord(pointer.releaseId,directory);}catch(error){if(error.code==='ENOENT')return null;throw error;}};
 const flat=record=>record?{...record.candidate,...record.verification,verified:record.verified,versionId:record.versionId,verificationContext:record.verificationContext}:null;
 async function artifactDigest(directory){
  ensure(!(await lstat(directory)).isSymbolicLink());
  const list=[];async function walk(path){for(const item of (await readdir(path,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){ensure(!item.isSymbolicLink());const full=resolve(path,item.name);if(item.isDirectory())await walk(full);else {ensure(item.isFile());list.push(relative(directory,full).replaceAll('\\','/')+'\0'+sha256(await readFile(full))+'\n');}}}await walk(directory);return sha256(list.join(''));
 }
 if(action==='prepare'){
  phase='prepare-local-candidate';const target=options.environment,operation=options.operation||'deploy';ensure(['demo','production'].includes(target)&&['deploy','rollback'].includes(operation));
  const entry=registry[target];ensure(entry?.origin&&entry.projectRef&&entry.workerName);
  const previous=await current(target),accountId=process.env.CLOUDFLARE_ACCOUNT_ID;
  let content;
  if(operation==='rollback'){
   const older=await readRecord(options.to);ensure(previous&&older.candidate.environment===target&&older.candidate.worker===entry.workerName&&older.candidate.projectRef===entry.projectRef&&older.candidate.accountId===accountId);
   ensure(older.candidate.releaseId!==previous.candidate.releaseId);
   const {releaseId:oldId,...old}=older.candidate;
   content={...old,schemaVersion:1,operation:'rollback',previousReleaseId:previous.candidate.releaseId,targetReleaseId:oldId,versionId:older.versionId,createdAt:new Date().toISOString(),...(older.baseline?{legacyBaseline:true,migrationSetSha256:previous.candidate.migrationSetSha256}:{})};
  }else{
   ensure(!git('status','--porcelain'));const source=resolve(options.artifact||'dist'),within=relative(root,source);ensure(within&&!isAbsolute(within)&&!within.startsWith('..'));
   const manifest=await checkArtifact(source);ensure(manifest.releaseReady&&manifest.environment===target&&manifest.appOrigin===entry.origin&&manifest.projectRef===entry.projectRef&&(!manifest.siteId||manifest.siteId===site.siteId)&&manifest.sourceCommit===git('rev-parse','HEAD')&&manifest.sourceTree===await sourceTreeHash()&&!manifest.workingTreeDirty);
   const artifactSha256=await artifactDigest(source);
   content={schemaVersion:1,operation:'deploy',environment:target,...(!site.primary?{siteId:site.siteId}:{}),worker:entry.workerName,origin:entry.origin,projectRef:entry.projectRef,accountId,sourceBranch:git('branch','--show-current'),sourceCommit:manifest.sourceCommit,sourceTree:manifest.sourceTree,templateSha256:manifest.templateSha256,migrationSetSha256:manifest.migrationSetSha256,artifactSha256,previousReleaseId:previous?.candidate.releaseId||null,createdAt:new Date().toISOString()};
   const candidate={...content,releaseId:releaseId(content)};assertCandidate(candidate);
   const archive=resolve(home,'artifacts',artifactSha256);await mkdir(dirname(archive),{recursive:true});
   try{await cp(source,archive,{recursive:true,force:false,errorOnExist:true});}catch(error){if(error.code!=='ERR_FS_CP_EEXIST'&&error.code!=='EEXIST')throw error;}
   ensure(await artifactDigest(archive)===artifactSha256);
  }
  const candidate={...content,releaseId:releaseId(content)};assertCandidate(candidate);
  if(target==='production')assertPromotion(candidate,flat(await current('demo')),flat(previous));
  await mkdir(resolve(home,'candidates'),{recursive:true});const path=resolve(home,'candidates',candidate.releaseId+'.json');await writeFile(path,JSON.stringify(candidate,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({prepared:true,externalChanges:false,candidate:relative(root,path),...candidate,requiresApproval:true}));
 }else{
  phase='exact-release-approval';ensure(options.candidate&&options['free-tier']&&options.schema);
  const candidate=await json(options.candidate);assertCandidate(candidate);
  ensure((candidate.siteId??null)===(site.primary?null:site.siteId));
  const approval=options.approval?await json(options.approval):demoApproval(candidate,await json('work/releases/demo-authorization.json'));
  assertReleaseApproval(candidate,approval);assertFreeTier(candidate,await json(options['free-tier']));assertSchemaReview(candidate,await json(options.schema));
  const target=candidate.environment,entry=registry[target],previous=await current(target);
  phase='recorded-rollback-baseline';ensure(previous);
  ensure(entry?.origin===candidate.origin&&entry.projectRef===candidate.projectRef&&entry.workerName===candidate.worker&&process.env.CLOUDFLARE_ACCOUNT_ID===candidate.accountId&&process.env.CLOUDFLARE_API_TOKEN&&candidate.previousReleaseId===(previous?.candidate.releaseId||null));
  assertPromotion(candidate,flat(await current('demo')),flat(previous));
  let demoInputs;
  if(target==='demo'&&!candidate.legacyBaseline){
   const config=validateEnvironment({target:'demo',origin:entry.origin,supabaseUrl:`https://${entry.projectRef}.supabase.co`,publishableKey:process.env.BINDER_SUPABASE_PUBLISHABLE_KEY,sourceCommit:candidate.sourceCommit,sourceTree:candidate.sourceTree},registry);
   const users=Object.fromEntries(DEMO_USERS.map(role=>[role,{email:`binder-${role}@demo.invalid`,password:process.env[`BINDER_DEMO_${role.toUpperCase()}_PASSWORD`]}]));
   demoInputs={config,users,fixture:await json(options.fixture||'work/demo-fixture-receipt.json')};validateDemoProbeInputs(demoInputs);
  }
  if(target==='production'){
   const setup=await json(site.primary?'config/release-flow.json':site.reviewPath);ensure(setup.productionAutomaticBuildsDisabled===true&&setup.productionRollbackBaselineVerified===true);
   const reviews=await json(site.reviewPath);ensure(pendingReviews('production',{...entry,...(!site.primary?{siteId:site.siteId}:{})},{},reviews).length===0);
  }
  let archive,manifest,backupPreservation=null;
  if(!candidate.legacyBaseline){archive=resolve(home,'artifacts',candidate.artifactSha256);ensure(await artifactDigest(archive)===candidate.artifactSha256);manifest=await checkArtifact(archive);for(const key of ['sourceCommit','sourceTree','templateSha256','migrationSetSha256'])ensure(manifest[key]===candidate[key]);ensure(manifest.environment===target&&manifest.releaseReady);}
  const cf=async(path,method='GET',body)=>{
   ensure(path.startsWith('workers/scripts/'+candidate.worker+'/'));
   const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${candidate.accountId}/${path}`,{method,redirect:'error',headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
   const data=await response.json();ensure(response.ok&&data.success===true);return data.result;
  };
  const activeVersion=async()=>{const data=await cf('workers/scripts/'+candidate.worker+'/deployments');const latest=[...(data.deployments||[])].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];ensure(latest?.versions?.length===1&&latest.versions[0].percentage===100);return latest.versions[0].version_id;};
  phase='current-worker-version';const beforeVersion=await activeVersion();if(previous)ensure(beforeVersion===previous.versionId);
  if(candidate.operation==='deploy'){
   phase='immutable-source';ensure(!git('status','--porcelain')&&git('rev-parse','HEAD')===candidate.sourceCommit&&git('branch','--show-current')===candidate.sourceBranch&&await sourceTreeHash()===candidate.sourceTree);
   ensure(['https://github.com/example-org/Binder-Company','https://github.com/example-org/Binder-Company.git'].includes(git('config','--get','remote.origin.url'))&&git('ls-remote','--heads','origin','refs/heads/'+candidate.sourceBranch).split(/\s+/)[0]===candidate.sourceCommit);
   const config=await json(resolve(archive,'server/wrangler.json'));assertWorkerIsolation(config,entry);
   const normalized=executionConfig(config,entry,resolve(archive,'server').replaceAll('\\','/'),resolve(archive,'client').replaceAll('\\','/'));assertWorkerIsolation(normalized,entry);
   const path=resolve(home,'execution',candidate.releaseId+'.json');await mkdir(dirname(path),{recursive:true});await writeFile(path,JSON.stringify(normalized));
   const wrangler=await json('node_modules/wrangler/package.json');ensure(wrangler.version==='4.156.2');
   const env={...process.env,PATH:dirname(process.execPath)+delimiter+process.env.PATH,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false'};
   for(const name of Object.keys(env))if(/PASSWORD|SERVICE_ROLE|SUPABASE_ADMIN|SUPABASE_SECRET/.test(name))delete env[name];
   if(target==='production'){phase='production-backup-preservation';backupPreservation=await preserveProduction(candidate,options['backup-authorization']);assertReleaseApproval(candidate,approval);ensure(await activeVersion()===beforeVersion&&!git('status','--porcelain')&&git('rev-parse','HEAD')===candidate.sourceCommit);}
   phase='deploy-selected-worker';externalMutationAttempted=true;const result=spawnSync(process.execPath,[resolve('node_modules/wrangler',wrangler.bin.wrangler),'deploy','--config',path],{env,encoding:'utf8',maxBuffer:8000000,timeout:180000});ensure(result.status===0);externallyChanged=true;
  }else{
   phase='rollback-known-application-version';const older=await readRecord(candidate.targetReleaseId);ensure(older.versionId===candidate.versionId&&older.candidate.environment===target&&older.candidate.artifactSha256===candidate.artifactSha256);
   if(target==='production'){phase='production-backup-preservation';backupPreservation=await preserveProduction(candidate,options['backup-authorization']);assertReleaseApproval(candidate,approval);ensure(await activeVersion()===beforeVersion);}
   externalMutationAttempted=true;await cf('workers/scripts/'+candidate.worker+'/deployments','POST',{strategy:'percentage',versions:[{version_id:candidate.versionId,percentage:100}]});externallyChanged=true;
  }
  phase='verify-deployed-version';const versionId=await activeVersion();if(candidate.operation==='rollback')ensure(versionId===candidate.versionId);
  if(!candidate.legacyBaseline){const response=await fetch(candidate.origin+'/__binder/release',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});ensure(response.ok);const deployed=await response.json();ensure(deployed.environment===target);for(const key of ['sourceCommit','sourceTree','templateSha256','migrationSetSha256'])ensure(deployed[key]===candidate[key]);}
  let verification={versionVerified:true,sourceVersionKnown:!candidate.legacyBaseline};
  if(target==='demo'&&!candidate.legacyBaseline){
   phase='real-demo-auth-and-storage-checks';verification=await verifyDemoBoundary({...demoInputs,expected:manifest});
  }
  const record={candidate,versionId,verification,verificationContext:'reviewed-local-release',verified:true,checkedAt:new Date().toISOString(),previousVersionId:beforeVersion,standingAuthorizationSha256:approval.standingAuthorizationSha256||null,automaticDatabaseChanges:false,...(backupPreservation?{backupPreservation}:{})};
  await mkdir(resolve(home,'records'),{recursive:true});await writeFile(resolve(home,'records',candidate.releaseId+'.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  const pointer=resolve(home,'current-'+target+'.json'),temporary=pointer+'.pending';await writeFile(temporary,JSON.stringify({releaseId:candidate.releaseId})+'\n');await rename(temporary,pointer);
  console.log(JSON.stringify({deployed:true,environment:target,operation:candidate.operation,releaseId:candidate.releaseId,sourceCommit:candidate.sourceCommit,templateSha256:candidate.templateSha256,versionId,automaticDatabaseChanges:false}));
 }
}catch{console.log(JSON.stringify({passed:false,phase,externallyChanged,externalMutationAttempted,externalChangeState:externallyChanged?'confirmed':externalMutationAttempted?'possible':'none',errorType:'reviewed-local-release-stopped',rawOutputWithheld:true,automaticRollback:false,automaticDatabaseChanges:false}));process.exitCode=1;}
