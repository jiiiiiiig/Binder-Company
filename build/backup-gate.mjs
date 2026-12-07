import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat,readdir,readFile } from 'node:fs/promises';
import { isAbsolute,relative,resolve } from 'node:path';
import { loadCompanyTarget } from './company-targets.mjs';
const reject=()=>{throw new Error('Production preservation not verified');};
const sha=value=>createHash('sha256').update(value).digest('hex');
export function assertPreservation(candidate,receipt,now=Date.now()){
 if(candidate.environment!=='production'||receipt?.preservationVerified!==true)reject();
 if(receipt.environment!=='production'||receipt.projectRef!==candidate.projectRef||receipt.origin!==candidate.origin||!/^[a-f0-9]{64}$/.test(receipt.encryptedSha256||''))reject();
 for(const field of ['databaseBackupAt','browserPreservedAt'])if(!Number.isFinite(Date.parse(receipt[field]))||Date.parse(receipt[field])>now)reject();
 if(now-Date.parse(receipt.databaseBackupAt)>7200000)reject();
 return receipt;
}
export async function verifyBackupProgram(root,authorization){
 if(authorization?.approved!==true||authorization.freeOnly!==true||authorization.maximumAdditionalCost!==0||!/^[a-f0-9]{64}$/.test(authorization.packageId||''))reject();
 const manifest=JSON.parse(await readFile(resolve(root,'installed-package.json'),'utf8'));
 if(manifest.packageId!==authorization.packageId||!Array.isArray(manifest.files))reject();
 const canonical=JSON.stringify(manifest.files).split('').map(char=>char.charCodeAt(0)<=127?char:'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0')).join('');
 if(sha(canonical)!==authorization.packageId)reject();
 const expectedPaths=new Set(manifest.files.filter(item=>item.path.startsWith('app/')).map(item=>item.path.slice(4)));
 const actualPaths=new Set();
 async function inventory(directory,prefix=''){
  for(const entry of await readdir(directory,{withFileTypes:true})){
   if(entry.isSymbolicLink())reject();
   const name=prefix+entry.name;
   if(entry.isDirectory())await inventory(resolve(directory,entry.name),name+'/');
   else if(entry.isFile())actualPaths.add(name);
   else reject();
  }
 }
 await inventory(resolve(root,'program'));
 if(actualPaths.size!==expectedPaths.size||[...actualPaths].some(path=>!expectedPaths.has(path)))reject();
 // The actual program and runtime bytes must match the explicitly reviewed package.
 for(const entry of manifest.files.filter(item=>item.path.startsWith('app/'))){
  const path=resolve(root,'program',entry.path.slice(4)),within=relative(resolve(root,'program'),path);
  if(!within||isAbsolute(within)||within.startsWith('..')||!/^[a-f0-9]{64}$/.test(entry.sha256)|| (await lstat(path)).isSymbolicLink()||sha(await readFile(path))!==entry.sha256)reject();
 }
 const required=['app/cli.py','app/engine.py','app/crypto_store.py','app/runtime/python/python.exe','app/runtime/python/python313._pth'];
 if(required.some(path=>!manifest.files.some(item=>item.path===path)))reject();
 return true;
}
export function backupInstallationRoot(candidate,authorization,userProfile,site){
 if(candidate.environment!=='production'||!userProfile||!site||site.entry?.origin!==candidate.origin||site.entry?.projectRef!==candidate.projectRef||site.entry?.workerName!==candidate.worker)reject();
 const additional=site.primary===false;
 if(additional?candidate.siteId!==site.siteId||!/^[a-z][a-z0-9-]{0,39}$/.test(candidate.siteId||''):candidate.siteId!==undefined)reject();
 if(authorization?.environment!=='production'||authorization.siteId!==candidate.siteId||authorization.projectRef!==candidate.projectRef||authorization.origin!==candidate.origin)reject();
 const root=resolve(userProfile,'Documents',additional?'BinderBackup-'+candidate.siteId:'BinderBackup');
 if(resolve(authorization.directory||'')!==root)reject();
 return root;
}
export async function preserveProduction(candidate,authorizationPath){
 if(process.platform!=='win32'||!process.env.USERPROFILE||!authorizationPath)reject();
 const authorization=JSON.parse(await readFile(authorizationPath,'utf8'));
 const site=await loadCompanyTarget(process.cwd(),candidate.siteId,'production');
 const root=backupInstallationRoot(candidate,authorization,process.env.USERPROFILE,site);
 await verifyBackupProgram(root,authorization);
 if(!site.primary){
  const manifest=JSON.parse(await readFile(resolve(root,'installed-package.json'),'utf8'));
  if(['app/company_scope.py','app/company-targets.json'].some(path=>!manifest.files.some(item=>item.path===path)))reject();
  const registry=JSON.parse(await readFile(resolve(root,'program/company-targets.json'),'utf8'));
  const entry=registry.production?.[candidate.siteId];
  if(registry.primarySite===candidate.siteId||!entry||entry.origin!==candidate.origin||entry.projectRef!==candidate.projectRef||entry.workerName!==candidate.worker)reject();
 }
 const executable=resolve(root,'program/runtime/python/python.exe'),script=resolve(root,'program/cli.py');
 const env={...process.env};for(const key of Object.keys(env))if(/PASSWORD|SECRET|TOKEN|SERVICE_ROLE|^PG/.test(key))delete env[key];
 for(const operation of ['run','check']){
  const result=spawnSync(executable,[script,operation,'--home',root],{env,encoding:'utf8',maxBuffer:1048576,timeout:1200000,windowsHide:true});
  let value;try{value=JSON.parse(result.stdout);}catch{reject();}
  result.stdout='';result.stderr='';if(result.status!==0)reject();
  if(operation==='check')return assertPreservation(candidate,value);
 }
 reject();
}
