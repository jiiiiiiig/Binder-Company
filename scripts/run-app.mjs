import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const command=process.argv[2];
if(!['build','dev','start'].includes(command))throw new Error('Unsupported local command');
const pkg=JSON.parse(readFileSync('node_modules/vinext/package.json','utf8'));
const bin=typeof pkg.bin==='string'?pkg.bin:pkg.bin.vinext;
const result=spawnSync(process.execPath,[resolve('node_modules/vinext',bin),command],{stdio:command==='build'?'pipe':'inherit',maxBuffer:15*1024*1024,env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',WRANGLER_REGISTRY_PATH:resolve('.wrangler/registry'),WRANGLER_LOG_PATH:resolve('.wrangler/wrangler.log')}});
let exitCode=result.status??1,retainedClientFiles=0;
if(command==='build'&&exitCode===0){try{const {retainClientAssets}=await import('../build/retained-client-assets.mjs');({retainedClientFiles}=await retainClientAssets());}catch{exitCode=1;}}
if(command==='build')console.log(JSON.stringify({buildPassed:exitCode===0,exitCode,retainedClientFiles,details:exitCode===0?'Local build complete':'Original build output withheld'}));
process.exit(exitCode);

