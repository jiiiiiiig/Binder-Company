import { createHash } from 'node:crypto';
import { copyFile,lstat,mkdir,readFile,readdir,writeFile } from 'node:fs/promises';
import { dirname,relative,resolve } from 'node:path';
import { loadCompanyTarget } from './company-targets.mjs';
import { assertCandidate } from './release-flow.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const RETAINED_CLIENT_LIMITS={releases:3,ageMs:7*86400000,files:1024,bytes:16000000};
const safePath=path=>/^_next\/static\/(chunks|media)\/[A-Za-z0-9_./-]+\.(js|mjs|css)$/.test(path)&&!path.split('/').some(part=>part==='..'||part==='.'||!part);
const reject=()=>{throw Error('Previous client assets rejected; preserve the reviewed environment boundary');};
async function files(directory,prefix=''){
 const found=[];for(const item of (await readdir(directory,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
  if(item.isSymbolicLink())reject();const path=prefix+item.name,full=resolve(directory,item.name);
  if(item.isDirectory())found.push(...await files(full,path+'/'));else if(item.isFile())found.push(path);else reject();
 }return found;
}
export async function retainedArtifactDigest(directory){
 if((await lstat(directory)).isSymbolicLink())reject();const parts=[];
 for(const path of await files(directory))parts.push(path+'\0'+sha(await readFile(resolve(directory,path)))+'\n');
 return sha(parts.join(''));
}
export async function verifyRetainedClientAssets(directory,manifest){
 if(manifest.clientAssetRetentionVersion===undefined)return; // Recorded older releases remain readable.
 const record=manifest.retainedClientAssets;
 if(manifest.clientAssetRetentionVersion!==1||record?.version!==1||!Array.isArray(record.files)||record.files.length>RETAINED_CLIENT_LIMITS.files)reject();
 const seen=new Set();let bytes=0;
 for(const file of record.files){
  if(!safePath(file.path)||seen.has(file.path)||file.environment!==manifest.environment||file.origin!==manifest.appOrigin||file.projectRef!==manifest.projectRef||!/^[a-f0-9]{64}$/.test(file.sourceReleaseId)||!/^[a-f0-9]{40}$/.test(file.sourceCommit)||!/^[a-f0-9]{64}$/.test(file.sha256))reject();
  seen.add(file.path);const path=resolve(directory,'client',file.path);if((await lstat(path)).isSymbolicLink())reject();const data=await readFile(path);bytes+=data.length;if(sha(data)!==file.sha256)reject();
 }if(bytes>RETAINED_CLIENT_LIMITS.bytes)reject();
}
/** Keep only recent, verified code files from this exact environment. Never retain HTML, PDFs, uploads, server bundles, secrets or another company's build. */
export async function retainClientAssets(directory='dist',{root=process.cwd(),now=Date.now()}={}){
 const manifestPath=resolve(directory,'server/binder-release.json'),manifest=JSON.parse(await readFile(manifestPath,'utf8')),retained={version:1,files:[]};
 if(manifest.environment!=='local'){
  const site=await loadCompanyTarget(root,manifest.environment==='production'?manifest.siteId:undefined,manifest.environment),entry=site.entry;
  if(manifest.appOrigin!==entry.origin||manifest.projectRef!==entry.projectRef)reject();
  const ledger=resolve(root,site.ledgerDirectory);let pointer;
  try{pointer=JSON.parse(await readFile(resolve(ledger,'current-'+manifest.environment+'.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  const planned=new Map();let addedBytes=0;
  for(let index=0,id=pointer?.releaseId;id&&index<RETAINED_CLIENT_LIMITS.releases;index++){
   if(!/^[a-f0-9]{64}$/.test(id))reject();const record=JSON.parse(await readFile(resolve(ledger,'records',id+'.json'),'utf8'));
   if(record.kind==='provider-baseline')break;
   const source=record.candidate;assertCandidate(source);
   if(record.verified!==true||source.releaseId!==id||source.environment!==manifest.environment||source.origin!==entry.origin||source.projectRef!==entry.projectRef||source.worker!==entry.workerName)reject();
   const age=now-Date.parse(source.createdAt);if(!Number.isFinite(age)||age<0)reject();if(age>RETAINED_CLIENT_LIMITS.ageMs)break;
   const archive=resolve(ledger,'artifacts',source.artifactSha256);if(await retainedArtifactDigest(archive)!==source.artifactSha256)reject();
   const old=JSON.parse(await readFile(resolve(archive,'server/binder-release.json'),'utf8'));
   if(old.environment!==manifest.environment||old.appOrigin!==entry.origin||old.projectRef!==entry.projectRef||old.sourceCommit!==source.sourceCommit||old.sourceTree!==source.sourceTree)reject();
   const inherited=new Set((old.retainedClientAssets?.files??[]).map(item=>item.path));
   for(const path of await files(resolve(archive,'client'))){
    if(!safePath(path)||inherited.has(path))continue;
    const input=resolve(archive,'client',path),data=await readFile(input),hash=sha(data);let existing;
    try{existing=await readFile(resolve(directory,'client',path));}catch(error){if(error.code!=='ENOENT')throw error;}
    if(existing){if(sha(existing)!==hash)reject();continue;}
    if(planned.has(path)){if(planned.get(path).sha256!==hash)reject();continue;}
    addedBytes+=data.length;if(addedBytes>RETAINED_CLIENT_LIMITS.bytes||planned.size>=RETAINED_CLIENT_LIMITS.files)reject();
    planned.set(path,{path,sha256:hash,environment:manifest.environment,origin:entry.origin,projectRef:entry.projectRef,sourceReleaseId:id,sourceCommit:source.sourceCommit,input});
   }id=source.previousReleaseId;
  }
  for(const item of planned.values()){
   const target=resolve(directory,'client',item.path);if(relative(resolve(directory,'client'),target).startsWith('..'))reject();
   await mkdir(dirname(target),{recursive:true});await copyFile(item.input,target);const {input,...metadata}=item;void input;retained.files.push(metadata);
  }
 }
 manifest.clientAssetRetentionVersion=1;manifest.retainedClientAssets=retained;
 await verifyRetainedClientAssets(directory,manifest);await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
 return {retainedClientFiles:retained.files.length};
}
