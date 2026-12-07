import { readFile,readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCompanyTarget,productionProjectRefs } from '../build/company-targets.mjs';
import { verifyRetainedClientAssets } from '../build/retained-client-assets.mjs';
export async function checkArtifact(directory='dist') {
 const manifest=JSON.parse(await readFile(resolve(directory,'server/binder-release.json'),'utf8'));
 const registry=JSON.parse(await readFile('config/environment-targets.json','utf8'));
 const companies=JSON.parse(await readFile('config/company-targets.json','utf8'));
 const site=await loadCompanyTarget(process.cwd(),manifest.environment==='production'?manifest.siteId:undefined,manifest.environment);
 if(manifest.environment!=='local'&&(manifest.appOrigin!==site.entry.origin||manifest.projectRef!==site.entry.projectRef))throw new Error('Artifact target mismatch');
 const foreignRefs=productionProjectRefs(registry,companies).filter(ref=>ref!==manifest.projectRef);
 const findings=[];
 async function walk(dir){for(const item of await readdir(dir,{withFileTypes:true})){const path=resolve(dir,item.name);if(item.isSymbolicLink())throw new Error('Artifact link rejected');if(item.isDirectory()){await walk(path);continue;}const data=await readFile(path),source=data.toString('utf8');
  if(/^\.env(?:\.|$)|^\.dev\.vars(?:\.|$)|\.pem$|\.key$/i.test(item.name))findings.push({path:path.slice(resolve(directory).length+1),type:'credential-file'});
  if(/sb_secret_[A-Za-z0-9_-]{12,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}/.test(source))findings.push({path:path.slice(resolve(directory).length+1),type:'privileged-credential'});
  for(const token of source.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)||[]){try{if(JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).role==='service_role')findings.push({path:path.slice(resolve(directory).length+1),type:'privileged-jwt'});}catch{/* Optional metadata may be absent; preserve the existing fallback. */}}
  if(foreignRefs.some(ref=>source.includes(ref)))findings.push({path:path.slice(resolve(directory).length+1),type:'foreign-company-project-reference'});
  for(const endpoint of source.matchAll(/(?:https|wss):\/\/([a-z0-9]{20})\.supabase\.co/g))if(endpoint[1]!==manifest.projectRef)findings.push({path:path.slice(resolve(directory).length+1),type:'unexpected-backend-endpoint'});
 }}
 await walk(resolve(directory));
 await verifyRetainedClientAssets(directory,manifest);
 if(findings.length){console.log(JSON.stringify({findings}));throw new Error('Artifact rejected; sensitive values withheld');}
 return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 try{const manifest=await checkArtifact(process.argv[2]);console.log(JSON.stringify({artifactScan:'passed',environment:manifest.environment,sourceCommit:manifest.sourceCommit,sourceTree:manifest.sourceTree,releaseReady:manifest.releaseReady,withheldAssets:manifest.withheldAssets}));}catch{console.error('Artifact verification failed; original output withheld');process.exit(1);}
}
