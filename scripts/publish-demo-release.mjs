import { execFileSync,spawnSync } from 'node:child_process';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { sourceTreeHash } from '../build/isolation-config.mjs';
import { assertCandidate,assertFreeTier,assertReleaseApproval,demoApproval } from '../build/release-flow.mjs';
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const ensure=value=>{if(!value)throw new Error('Private review publication stopped');};
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore'],env:{...process.env,GIT_TERMINAL_PROMPT:'0'}}).trim();
let phase='publication-approval',pushAttempted=false;
try{
 const options={};const args=process.argv.slice(2);ensure(args.length%2===0);for(let i=0;i<args.length;i+=2){ensure(/^--[a-z-]+$/.test(args[i])&&!Object.hasOwn(options,args[i].slice(2)));options[args[i].slice(2)]=args[i+1];}
 const candidate=await json(options.candidate);assertCandidate(candidate);ensure(candidate.environment==='demo'&&candidate.operation==='deploy');
 let approval;
 if(options.approval){approval=await json(options.approval);ensure(approval.publishPrivateBranch===true);}else{const authorization=await json('work/releases/demo-authorization.json');ensure(authorization.publishPrivateBranch===true);approval=demoApproval(candidate,authorization);}
 assertReleaseApproval(candidate,approval);assertFreeTier(candidate,await json(options['free-tier']));
 const safety=await json(options['build-safety']);ensure(safety.repository==='example-org/Binder-Company'&&safety.productionBranch==='main'&&safety.previewBuildsEnabled===false&&safety.settingsChanged===false&&Date.now()-Date.parse(safety.checkedAt)>=0&&Date.now()-Date.parse(safety.checkedAt)<15*60000);
 phase='source-and-private-repository';ensure(!git('status','--porcelain')&&git('rev-parse','HEAD')===candidate.sourceCommit&&git('branch','--show-current')===candidate.sourceBranch&&await sourceTreeHash()===candidate.sourceTree);
 ensure(['https://github.com/example-org/Binder-Company','https://github.com/example-org/Binder-Company.git'].includes(git('config','--get','remote.origin.url')));
 const filled=spawnSync('git',['credential','fill'],{input:'protocol=https\nhost=github.com\n\n',encoding:'utf8',env:{...process.env,GIT_TERMINAL_PROMPT:'0'},maxBuffer:1048576});
 const token=filled.stdout?.split(/\r?\n/).find(line=>line.startsWith('password='))?.slice(9);filled.stdout='';ensure(filled.status===0&&token);
 async function api(path,method='GET',body){const response=await fetch('https://api.github.com/repos/example-org/Binder-Company'+path,{method,redirect:'error',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2026-03-10',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});let data;try{data=await response.json();}catch{/* Optional metadata may be absent; preserve the existing fallback. */}ensure(response.ok);return data;}
 const repository=await api(''),hooks=await api('/hooks');ensure(repository.private===true&&repository.default_branch==='main'&&Array.isArray(hooks)&&hooks.length===0);
 phase='push-private-review-branch';pushAttempted=true;git('push','--porcelain','origin','HEAD:refs/heads/'+candidate.sourceBranch);
 ensure(git('ls-remote','--heads','origin','refs/heads/'+candidate.sourceBranch).split(/\s+/)[0]===candidate.sourceCommit);
 phase='draft-pull-request';const prs=await api('/pulls?'+new URLSearchParams({state:'open',base:'main',head:'example-owner:'+candidate.sourceBranch}));ensure(prs.length<=1);let pr=prs[0];
 if(!pr)pr=await api('/pulls','POST',{title:'Review Binder release '+candidate.sourceCommit.slice(0,7),head:candidate.sourceBranch,base:'main',draft:true,body:`Review candidate ${candidate.releaseId}.\n\nCommon code: ${candidate.sourceCommit}\nCommon workbook: ${candidate.templateSha256}\n\nDemo first; production requires separate explicit approval. This draft does not authorize a main merge.`});
 ensure(pr.draft===true&&pr.head.sha===candidate.sourceCommit&&pr.base.ref==='main');
 const result={published:true,sourceCommit:candidate.sourceCommit,sourceBranch:candidate.sourceBranch,releaseId:candidate.releaseId,draftPr:pr.html_url,mainMerged:false};
 await mkdir('work/releases/publications',{recursive:true});await writeFile(resolve('work/releases/publications',candidate.releaseId+'.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}catch{console.log(JSON.stringify({passed:false,phase,pushAttempted,errorType:'private-review-publication-stopped',mainMerged:false,rawOutputWithheld:true}));process.exitCode=1;}
