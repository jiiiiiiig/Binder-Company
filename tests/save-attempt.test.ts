import test from 'node:test';
import assert from 'node:assert/strict';
import {boundedSave,SaveWaitError,saveFailureMessage} from '../app/save-attempt.ts';
const deferred=<T>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done});return {promise,resolve};};

test('a stalled session or lookup releases the save and cannot submit a late write',async()=>{
 const reply=deferred<number>();let writes=0,signal:AbortSignal|undefined;
 const operation=boundedSave(async attempt=>{signal=attempt.signal;attempt.stage('latest');await reply.promise;attempt.checkpoint();attempt.stage('write');writes++;return true;},{timeoutMs:10});
 await assert.rejects(operation,error=>error instanceof SaveWaitError&&!error.writeStarted&&error.stage==='latest');
 assert.equal(signal?.aborted,true);assert.equal(writes,0);
 reply.resolve(1);await new Promise(setImmediate);assert.equal(writes,0);
});

test('an uncertain write keeps newer input and ignores its late response',async()=>{
 const reply=deferred<number>();let draft=20;
 const operation=boundedSave(async attempt=>{attempt.stage('write');const value=await reply.promise;attempt.checkpoint();draft=value;return true;},{timeoutMs:10});
 let failure:unknown;
 try{await operation;}catch(error){failure=error;}
 assert.ok(failure instanceof SaveWaitError&&failure.writeStarted);
 assert.match(saveFailureMessage(failure),/다시 저장하면 최신 값과 대조/);
 draft=30;
 await boundedSave(async attempt=>{attempt.stage('latest');attempt.checkpoint();return true;});
 reply.resolve(10);await new Promise(setImmediate);assert.equal(draft,30);
});

test('normal completion preserves the result and closes the attempt',async()=>{
 const stages:string[]=[];let lateCheck:(()=>void)|undefined;
 assert.equal(await boundedSave(async attempt=>{attempt.stage('settings');lateCheck=attempt.checkpoint;attempt.stage('write');return 7;},{onStage:stage=>stages.push(stage)}),7);
 assert.deepEqual(stages,['settings','write']);assert.throws(()=>lateCheck?.(),SaveWaitError);
 assert.ok(!saveFailureMessage({message:'PRIVATE_DETAIL'}).includes('PRIVATE_DETAIL'));
});
