import {mkdirSync,readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
mkdirSync('work',{recursive:true});
const binary=process.env.GITLEAKS_BINARY||'gitleaks';let failed=false;
for(const scope of ['git','dir']){
 const report=resolve(`work/gitleaks-${scope}-paths.jsonl`);
 const args=[scope,'.','--config=.gitleaks.toml','--redact=100','--no-banner','--log-level=error','--report-format=template','--report-template=scripts/gitleaks-report.tmpl',`--report-path=${report}`,...(scope==='git'?['--log-opts=--all']:[])];
 const result=spawnSync(binary,args,{encoding:'utf8',maxBuffer:10*1024*1024});
 const findings=existsSync(report)?readFileSync(report,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)):[];
 console.log(JSON.stringify({scanner:'gitleaks',scope,passed:result.status===0,findings}));
 if(result.status!==0)failed=true;
}
process.exit(failed?1:0);
