import test from 'node:test';import assert from 'node:assert/strict';
import {workerObservability} from '../build/worker-observability.mjs';
const policies={company:{enabled:true,sampling:1,persist:true,invocationLogs:true},secondary:{enabled:false}};
test('first production promotion preserves reviewed logging instead of inheriting the demo opt-out',()=>{
 assert.deepEqual(workerObservability('production','company',policies),{enabled:true,logs:{enabled:true,head_sampling_rate:1,invocation_logs:true,persist:true},traces:{enabled:false}});
 for(const target of ['demo','preview','local'])assert.deepEqual(workerObservability(target),{enabled:false});
});
test('unrecognized logging targets stop the build and returned policies cannot alter another build',()=>{
 for(const target of ['',undefined,'Production','unknown'])assert.throws(()=>workerObservability(target));
 const one=workerObservability('production','company',policies);one.logs!.enabled=false;assert.equal(workerObservability('production','company',policies).logs!.enabled,true);
});
test('SS preserves its reviewed collection opt-out without changing the primary policy',()=>{
 assert.deepEqual(workerObservability('production','secondary',policies),{enabled:false});
 assert.deepEqual(workerObservability('production','company',policies),workerObservability('production','company',policies));
 assert.throws(()=>workerObservability('production','unreviewed-company'));
 assert.throws(()=>workerObservability('production','company'));
});

