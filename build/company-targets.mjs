import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const reject=()=>{throw new Error('Binder company target rejected');};
const validName=value=>/^[a-z][a-z0-9-]{0,39}$/.test(value||'');
const validRef=value=>/^[a-z0-9]{20}$/.test(value||'');
const validOrigin=value=>{try{const url=new URL(value);return url.protocol==='https:'&&url.origin===value&&!url.username&&!url.password;}catch{return false;}};

// The existing target is explicit in the registry. An unknown or incomplete new
// company never falls back to that target. This module is build/release-only.
export function selectCompanyTarget(registry,companies,siteId,target){
 if(!companies||!validName(companies.primarySite)||!['demo','preview','production','local'].includes(target))reject();
 const selected=siteId===undefined?companies.primarySite:siteId;
 if(!validName(selected)||selected!==companies.primarySite&&!Object.hasOwn(companies.production||{},selected))reject();
 if(target!=='production'&&selected!==companies.primarySite)reject();
 const all=[{...registry.production,siteId:companies.primarySite},...Object.entries(companies.production||{}).map(([id,entry])=>({...entry,siteId:id}))];
 const isBlank=entry=>['origin','workerName','projectRef'].every(key=>!entry[key]);
 const reserved=[registry.demo,registry.preview].filter(Boolean);
 for(const entry of all){
  if(isBlank(entry)){if(entry.siteId!==companies.primarySite)reject();continue;}
  if(!validName(entry.siteId)||!/^binder(?:-[a-z0-9-]+)?$/.test(entry.workerName||'')||!validOrigin(entry.origin)||entry.projectRef&&!validRef(entry.projectRef))reject();
  for(const other of [...reserved,...all.filter(item=>item!==entry)]){
   if(entry.origin&&entry.origin===other.origin||entry.workerName&&entry.workerName===other.workerName||entry.projectRef&&entry.projectRef===other.projectRef)reject();
  }
  if(entry.customDomain){const host=new URL(entry.origin).hostname;if(entry.customDomain!==host||host.endsWith('.workers.dev'))reject();}
 }
 const entry=all.find(item=>item.siteId===selected);
 if(target==='production'&&(!validRef(entry.projectRef)||isBlank(entry)))reject();
 return Object.freeze({siteId:target==='demo'||target==='preview'?target:selected,primary:selected===companies.primarySite,
  registry:{...registry,production:entry},entry:target==='local'?null:target==='production'?entry:registry[target],
  ledgerDirectory:selected===companies.primarySite?'work/releases':`work/releases/companies/${selected}`,
  reviewPath:selected===companies.primarySite?'config/rollout-review.json':`config/company-readiness/${selected}.json`});
}

export async function loadCompanyTarget(root,siteId,target){
 const [registry,companies]=await Promise.all(['config/environment-targets.json','config/company-targets.json'].map(async path=>JSON.parse(await readFile(resolve(root,path),'utf8'))));
 return selectCompanyTarget(registry,companies,siteId,target);
}

export function productionProjectRefs(registry,companies){
 return [registry.production,...Object.values(companies.production||{})].map(entry=>entry?.projectRef).filter(validRef);
}
