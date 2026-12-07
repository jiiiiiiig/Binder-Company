import assert from 'node:assert/strict';
import { access,cp,mkdir,mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname,relative,resolve } from 'node:path';
import test from 'node:test';
import { releaseId } from '../build/release-flow.mjs';
import { retainClientAssets,retainedArtifactDigest,verifyRetainedClientAssets } from '../build/retained-client-assets.mjs';
const now=Date.parse('2026-11-23T00:00:00Z'),entry={origin:'https://demo.example.invalid',projectRef:'d'.repeat(20),workerName:'binder-demo'};
async function fixture(){
 const root=await mkdtemp(resolve(tmpdir(),'binder-retained-')),dist=resolve(root,'dist'),ledger=resolve(root,'work/releases');
 const write=async(path:string,value:unknown)=>{await mkdir(dirname(resolve(root,path)),{recursive:true});await writeFile(resolve(root,path),typeof value==='string'?value:JSON.stringify(value));};
 await write('config/environment-targets.json',{demo:entry,preview:{origin:'',projectRef:'',workerName:'binder-preview'},production:{origin:'https://safe.example.invalid',projectRef:'a'.repeat(20),workerName:'binder'}});await write('config/company-targets.json',{primarySite:'company',production:{secondary:{origin:'https://ss.example.invalid',projectRef:'s'.repeat(20),workerName:'binder-secondary'}}});
 const current={environment:'demo',siteId:'demo',appOrigin:entry.origin,projectRef:entry.projectRef,sourceCommit:'f'.repeat(40),sourceTree:'f'.repeat(64),clientAssetRetentionVersion:1};await write('dist/server/binder-release.json',current);await write('dist/client/_next/static/chunks/current-abcdefgh.js','export const current=1;');let seq=0;
 const seed=async({paths={'_next/static/chunks/pdf-abcdefgh.js':'export const pdf=1;'},previous=null,createdAt=new Date(now-60000).toISOString(),foreign=false,inherited=[]}:{paths?:Record<string,string>;previous?:string|null;createdAt?:string;foreign?:boolean;inherited?:string[]}={})=>{
  const sourceCommit=String(++seq).repeat(40),sourceTree='b'.repeat(64),stage='stage-'+seq;const old={environment:'demo',appOrigin:foreign?'https://other.example.invalid':entry.origin,projectRef:foreign?'x'.repeat(20):entry.projectRef,sourceCommit,sourceTree,...(inherited.length?{retainedClientAssets:{version:1,files:inherited.map(path=>({path}))}}:{})};
  await write(stage+'/server/binder-release.json',old);for(const [path,data]of Object.entries(paths))await write(stage+'/client/'+path,data);const digest=await retainedArtifactDigest(resolve(root,stage));await mkdir(resolve(ledger,'artifacts'),{recursive:true});await cp(resolve(root,stage),resolve(ledger,'artifacts',digest),{recursive:true});
  const content={schemaVersion:1,operation:'deploy',environment:'demo',worker:'binder-demo',origin:old.appOrigin,projectRef:old.projectRef,accountId:'e'.repeat(32),sourceBranch:'fix/client-retention',sourceCommit,sourceTree,templateSha256:'c'.repeat(64),migrationSetSha256:'d'.repeat(64),artifactSha256:digest,previousReleaseId:previous,createdAt};const candidate={...content,releaseId:releaseId(content)};
  await write('work/releases/records/'+candidate.releaseId+'.json',{candidate,verified:true});await write('work/releases/current-demo.json',{releaseId:candidate.releaseId});return candidate;
 };
 return {root,dist,ledger,write,seed,current,close:async()=>{const within=relative(resolve(tmpdir()),root);assert.ok(within.startsWith('binder-retained-')&&!within.includes('..'));await rm(root,{recursive:true,force:true});}};
}
test('retains a missing previous PDF module and worker, preserving current code and excluding documents and server files',async()=>{
 const f=await fixture();try{await f.seed({paths:{'_next/static/chunks/pdf-abcdefgh.js':'export const pdf=1;','_next/static/media/pdf.worker.abcdefgh.mjs':'export const worker=1;','_next/static/media/document.pdf':'fixture','index.html':'fixture'}});const result=await retainClientAssets(f.dist,{root:f.root,now});assert.equal(result.retainedClientFiles,2);assert.equal(await readFile(resolve(f.dist,'client/_next/static/chunks/pdf-abcdefgh.js'),'utf8'),'export const pdf=1;');assert.equal(await readFile(resolve(f.dist,'client/_next/static/chunks/current-abcdefgh.js'),'utf8'),'export const current=1;');await assert.rejects(access(resolve(f.dist,'client/_next/static/media/document.pdf')));await assert.rejects(access(resolve(f.dist,'client/index.html')));await verifyRetainedClientAssets(f.dist,JSON.parse(await readFile(resolve(f.dist,'server/binder-release.json'),'utf8')));}finally{await f.close();}
});
test('a foreign environment or modified previous artifact cannot contribute client code',async()=>{
 for(const tamper of [false,true]){const f=await fixture();try{const candidate=await f.seed({foreign:!tamper});if(tamper)await writeFile(resolve(f.ledger,'artifacts',candidate.artifactSha256,'client/_next/static/chunks/pdf-abcdefgh.js'),'changed');await assert.rejects(retainClientAssets(f.dist,{root:f.root,now}));await assert.rejects(access(resolve(f.dist,'client/_next/static/chunks/pdf-abcdefgh.js')));}finally{await f.close();}}
});
test('inherited client code is not retained transitively and releases older than seven days expire',async()=>{
 const f=await fixture();try{await f.seed({paths:{'_next/static/chunks/pdf-abcdefgh.js':'native','_next/static/chunks/inherited-abcdefgh.js':'older'},inherited:['_next/static/chunks/inherited-abcdefgh.js']});assert.equal((await retainClientAssets(f.dist,{root:f.root,now})).retainedClientFiles,1);await assert.rejects(access(resolve(f.dist,'client/_next/static/chunks/inherited-abcdefgh.js')));}finally{await f.close();}
 const old=await fixture();try{await old.seed({createdAt:new Date(now-8*86400000).toISOString()});assert.equal((await retainClientAssets(old.dist,{root:old.root,now})).retainedClientFiles,0);}finally{await old.close();}
});
test('retention follows only three verified releases and records the exact source boundary',async()=>{
 const f=await fixture();try{let previous:string|null=null;for(let i=0;i<4;i++){const candidate=await f.seed({paths:{['_next/static/chunks/module-'+i+'-abcdefgh.js']:'export const value='+i},previous});previous=candidate.releaseId;}assert.equal((await retainClientAssets(f.dist,{root:f.root,now})).retainedClientFiles,3);await assert.rejects(access(resolve(f.dist,'client/_next/static/chunks/module-0-abcdefgh.js')));const manifest=JSON.parse(await readFile(resolve(f.dist,'server/binder-release.json'),'utf8'));assert.ok(manifest.retainedClientAssets.files.every((file:{projectRef:string;origin:string})=>file.projectRef===entry.projectRef&&file.origin===entry.origin));}finally{await f.close();}
});
test('artifact verification rejects altered retained bytes and missing completion metadata',async()=>{
 const f=await fixture();try{await assert.rejects(verifyRetainedClientAssets(f.dist,f.current));await f.seed();await retainClientAssets(f.dist,{root:f.root,now});const manifest=JSON.parse(await readFile(resolve(f.dist,'server/binder-release.json'),'utf8'));await writeFile(resolve(f.dist,'client/_next/static/chunks/pdf-abcdefgh.js'),'changed');await assert.rejects(verifyRetainedClientAssets(f.dist,manifest));await verifyRetainedClientAssets(f.dist,{...f.current,clientAssetRetentionVersion:undefined});}finally{await f.close();}
});
