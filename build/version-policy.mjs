import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const reject=()=>{throw new Error('Release version policy rejected');};
export function parseVersion(value){
 if(typeof value!=='string'||!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value))reject();
 const parts=value.split('.').map(Number);if(!parts.every(Number.isSafeInteger))reject();return parts;
}
export function nextVersion(version,changeType){
 const [major,minor,patch]=parseVersion(version);
 const next=changeType==='major'?[major+1,0,0]:changeType==='minor'?[major,minor+1,0]:changeType==='patch'?[major,minor,patch+1]:null;
 if(!next?.every(Number.isSafeInteger))reject();return next.join('.');
}
export function assertReleaseCatalog(version,packageVersion,releases){
 parseVersion(version);if(version!==packageVersion||!Array.isArray(releases)||!releases.length||releases[0].version!==version)reject();
 const seen=new Set();for(let i=0;i<releases.length;i++){
  const entry=releases[i];parseVersion(entry.version);if(seen.has(entry.version)||!['major','minor','patch'].includes(entry.changeType)||!entry.title||!entry.changes?.length)reject();seen.add(entry.version);
  if(i<releases.length-1&&entry.version!==nextVersion(releases[i+1].version,entry.changeType))reject();
 }
}
export function assertPublishedVersionIdentity(version,sourceTree,published){
 for(const previous of published)if(previous.version===version&&previous.sourceTree!==sourceTree)reject();
}
/** Only local immutable demo-release metadata; never an operating DB connection. */
export async function publishedDemoVersions(root){
 const home=resolve(root,'work/releases'),result=[];let files;
 try{files=await readdir(resolve(home,'records'));}catch(error){if(error.code==='ENOENT')return result;throw error;}
 for(const file of files.filter(n=>/^[a-f0-9]{64}\.json$/.test(n))){
  const record=JSON.parse(await readFile(resolve(home,'records',file),'utf8')),c=record.candidate;
  if(!record.verified||c?.environment!=='demo'||!/^[a-f0-9]{64}$/.test(c.artifactSha256||''))continue;
  const manifest=JSON.parse(await readFile(resolve(home,'artifacts',c.artifactSha256,'server/binder-release.json'),'utf8'));
  if(manifest.appVersion){parseVersion(manifest.appVersion);result.push({version:manifest.appVersion,sourceTree:manifest.sourceTree});}
 }
 return result;
}
