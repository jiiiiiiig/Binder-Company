import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
test('local release and publication commands stop before external mutation without candidate approval',()=>{
 for(const [script,args] of [['scripts/release-local.mjs',['execute']],['scripts/publish-demo-release.mjs',[]],['scripts/production-baseline.mjs',['confirm']]] as const){
  const result=spawnSync(process.execPath,[script,...args],{encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'false',CLOUDFLARE_API_TOKEN:'',CLOUDFLARE_ACCOUNT_ID:''},maxBuffer:1048576});
  const record=JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1)!);assert.notEqual(result.status,0);assert.equal(record.passed,false);assert.notEqual(record.externallyChanged,true);assert.notEqual(record.pushAttempted,true);assert.notEqual(record.externalMutationAttempted,true);assert.notEqual(record.externalMutationPerformed,true);
 }
});
