import {readFile, readdir, mkdir, copyFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve, relative,extname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {validateEnvironment} from '../app/environment.mjs';
import {preparePublicAssets} from './public-assets.mjs';
import {prepareDemoDocuments} from './demo-documents.mjs';
import {pendingReviews} from './deployment-policy.mjs';
import {loadCompanyTarget} from './company-targets.mjs';
import {TIMELINE_START_YEAR,validateTimelineStartYear} from '../app/timeline.ts';
import {APP_VERSION,releases} from '../app/updates/releases.ts';
import {assertReleaseCatalog,assertPublishedVersionIdentity,publishedDemoVersions} from './version-policy.mjs';
export function sourceContentDigest(path,data){
 const text=new Set(['.ts','.tsx','.mjs','.mts','.css','.json','.yaml','.yml','.sql','.svg','.toml','.tmpl','.template','.txt','.md','.py','.ps1','.html','.cs']);
 return createHash('sha256').update(text.has(extname(path))?data.toString('utf8').replaceAll('\r\n','\n'):data).digest('hex');
}
export async function sourceTreeHash(root=process.cwd()) {
 const hash=createHash('sha256');
 const retired=new Set(JSON.parse(await readFile(resolve(root,'config/retired-public-assets.json'),'utf8')).paths.map(name=>'public/'+name));
 async function walk(dir){for(const item of (await readdir(resolve(root,dir),{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){if(item.name==='__pycache__'||item.name.endsWith('.pyc'))continue;const path=`${dir}/${item.name}`;if(retired.has(path)){hash.update('excluded:'+path+'\0');continue;}if(item.isSymbolicLink())throw new Error('Source link rejected');if(item.isDirectory())await walk(path);else {hash.update(path+'\0'+sourceContentDigest(path,await readFile(resolve(root,path)))+'\n');}}}
 for(const dir of ['app','worker','build','supabase','scripts','config','public','tests','.github'])await walk(dir);
 for(const name of ['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','eslint.config.mjs','vite.config.ts','tsconfig.json','.gitleaks.toml'])hash.update(name+'\0'+sourceContentDigest(name,await readFile(resolve(root,name)))+'\n');
 return hash.digest('hex');
}
export async function migrationSetHash(root=process.cwd()){
 const directory=resolve(root,'supabase/migrations'),parts=[];
 for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())parts.push(name+'\0'+sourceContentDigest(name,await readFile(resolve(directory,name)))+'\n');
 return createHash('sha256').update(parts.join('')).digest('hex');
}
export async function isolationConfig(env) {
 const root=process.cwd(),site=await loadCompanyTarget(root,env.BINDER_SITE,env.BINDER_ENVIRONMENT),registry=site.registry;
 const timelineStartYear=validateTimelineStartYear(site.entry?.timelineStartYear??TIMELINE_START_YEAR);
 const config=validateEnvironment({target:env.BINDER_ENVIRONMENT,origin:env.BINDER_APP_ORIGIN,supabaseUrl:env.BINDER_SUPABASE_URL,publishableKey:env.BINDER_SUPABASE_PUBLISHABLE_KEY,sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(),sourceTree:await sourceTreeHash(root)},registry);
 assertReleaseCatalog(APP_VERSION,JSON.parse(await readFile(resolve(root,'package.json'),'utf8')).version,releases);
 if(config.target!=='local')assertPublishedVersionIdentity(APP_VERSION,config.sourceTree,await publishedDemoVersions(root));
 const assets=JSON.parse(await readFile(resolve(root,'config/public-assets.json'),'utf8'));
 const templateSha256=assets.reviewedSha256['templates/researcher-clean.xlsx'],migrationSetSha256=await migrationSetHash(root);
 if(!/^[a-f0-9]{64}$/.test(templateSha256||''))throw new Error('Reviewed common workbook required');
 const publicNames={BINDER_ENVIRONMENT:config.target,BINDER_ORIGIN:config.origin,SUPABASE_URL:config.supabaseUrl,SUPABASE_PUBLISHABLE_KEY:config.publishableKey,BINDER_COMMIT:config.sourceCommit,BINDER_SOURCE:config.sourceTree,BINDER_PROJECT_REF:config.projectRef,BINDER_TEMPLATE_SHA256:templateSha256,BINDER_MIGRATION_SET_SHA256:migrationSetSha256,BINDER_TIMELINE_START_YEAR:timelineStartYear};
 const define=Object.fromEntries(Object.entries(publicNames).map(([key,value])=>[`process.env.NEXT_PUBLIC_${key}`,JSON.stringify(value)]));
 const retired=JSON.parse(await readFile(resolve(root,'config/retired-public-assets.json'),'utf8'));
 const review=JSON.parse(await readFile(resolve(root,site.reviewPath),'utf8'));
 const demo=JSON.parse(await readFile(resolve(root,'config/demo-readiness.json'),'utf8'));
 const publicDir=resolve(root,`work/public-${config.target}-${Date.now()}`);
 const prepared=await preparePublicAssets(root,publicDir,assets.reviewedSha256,retired.paths);
 const examples=await prepareDemoDocuments(root,publicDir,config.target);
 define['process.env.NEXT_PUBLIC_BINDER_DEMO_DOCUMENTS_SHA256']=JSON.stringify(examples.catalogSha256);
 prepared.copied.push(...examples.copied);
 const pending=pendingReviews(config.target,{...config,...(!site.primary?{siteId:site.siteId}:{})},demo,review);
 const workingTreeDirty=!!execFileSync('git',['status','--porcelain'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
 const manifest={schemaVersion:3,clientAssetRetentionVersion:1,appVersion:APP_VERSION,environment:config.target,siteId:site.siteId,timelineStartYear,sourceCommit:config.sourceCommit,sourceTree:config.sourceTree,templateSha256,migrationSetSha256,workingTreeDirty,appOrigin:config.origin,projectRef:config.projectRef,releaseReady:config.target!=='local'&&prepared.withheld.length===0&&pending.length===0,withheldAssets:prepared.withheld,excludedLegacyAssets:prepared.excluded,approvedAssets:prepared.copied,pendingReviews:pending};
 return {config,siteId:site.siteId,define,publicDir,workerName:config.target==='local'?'binder-local':registry[config.target].workerName,plugin:{name:'binder-release-metadata',apply:'build',async closeBundle(){await mkdir(resolve(root,'dist/server'),{recursive:true});await writeFile(resolve(root,'dist/server/binder-release.json'),JSON.stringify(manifest,null,2)+'\n');}}};
}

