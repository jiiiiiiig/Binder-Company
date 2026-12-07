import { spawn,spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
const manifest=JSON.parse(await readFile('dist/server/binder-release.json','utf8'));
if(manifest.environment!=='local'||manifest.appOrigin!=='http://127.0.0.1:4173')throw new Error('Only the dedicated loopback QA build may run');
const reservation=createServer();await new Promise((ok,bad)=>{reservation.once('error',bad);reservation.listen(4173,'127.0.0.1',ok);});await new Promise(ok=>reservation.close(ok));
const child=spawn(process.execPath,['node_modules/wrangler/bin/wrangler.js','dev','--local','--config','dist/server/wrangler.json','--ip','127.0.0.1','--port','4173','--inspector-port','0','--show-interactive-dev-session=false','--log-level','error'],{stdio:['ignore','pipe','pipe'],env:{...process.env,CLOUDFLARE_API_TOKEN:'',CLOUDFLARE_ACCOUNT_ID:'',WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',WRANGLER_LOG_PATH:resolve('.wrangler/qa.log'),MINIFLARE_REGISTRY_PATH:resolve('.wrangler/registry'),WRANGLER_REGISTRY_PATH:resolve('.wrangler/registry')}});
// Child logs stay in memory and are never emitted or persisted.
child.stdout.resume();child.stderr.resume();
let resultCode=1;
try{
 let ready=false;
 for(let i=0;i<60;i++){if(child.exitCode!==null)break;try{const response=await fetch('http://127.0.0.1:4173/__binder/release',{redirect:'error',signal:AbortSignal.timeout(1000)});if(response.ok){const value=await response.json();if(value.environment==='local'&&value.sourceTree===manifest.sourceTree){ready=true;break;}}}catch{/* Optional metadata may be absent; preserve the existing fallback. */}await new Promise(ok=>setTimeout(ok,500));}
 if(!ready)throw new Error('Local worker startup failed');
 const tests=spawnSync(process.execPath,['scripts/verify-masked.mjs','tests/rendered-html.test.mjs'],{encoding:'utf8',maxBuffer:2e6,env:{...process.env,BINDER_TEST_BASE_URL:'http://127.0.0.1:4173'}});
 // The test wrapper emits only structured paths, counts and error categories.
 const result=JSON.parse((tests.stdout||'').trim());console.log(JSON.stringify({localHttpQa:result}));resultCode=tests.status??1;
}catch{console.error('Local HTTP QA failed; runtime output withheld');}
finally{
 if(child.pid){if(process.platform==='win32')spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore'});else{child.kill('SIGTERM');await Promise.race([new Promise(ok=>child.once('exit',ok)),new Promise(ok=>setTimeout(ok,3000))]);if(child.exitCode===null)child.kill('SIGKILL');}}
}
process.exitCode=resultCode;
