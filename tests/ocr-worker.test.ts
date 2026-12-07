import test from 'node:test';import assert from 'node:assert/strict';
import {createOcrWorker,ocrAssetPaths,OCR_JOB_TIMEOUT_MS} from '../app/hr/ocr-worker.ts';
const origin='https://demo.example.invalid',rectangle={left:1,top:1,width:10,height:10};
class Port{
 jobs:any[]=[];terminated=false;listeners=new Map<string,(event:any)=>void>();
 addEventListener(type:string,listener:any){this.listeners.set(type,listener);}removeEventListener(type:string){this.listeners.delete(type);}terminate(){this.terminated=true;}postMessage(value:unknown){this.jobs.push(value);}reply(status='resolve',data:any={}){const job=this.jobs.at(-1);this.listeners.get('message')?.({data:{jobId:job.jobId,status,data}});}
}
const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
async function ready(port:Port,ocr:ReturnType<typeof createOcrWorker>){const done=ocr.initialize('kor');for(let i=0;i<3;i++){port.reply();await flush();}await done;}

test('owned OCR worker initializes only from same-origin pinned assets and never caches documents/models in IndexedDB',async()=>{
 const port=new Port(),controller=new AbortController(),ocr=createOcrWorker(origin,controller.signal,url=>{assert.equal(url,origin+'/ocr/v7/worker.min.js');return port;});
 await assert.rejects(ocr.read(new Uint8Array([1]),rectangle,'text'));assert.equal(port.jobs.length,0);await ready(port,ocr);
 assert.deepEqual(port.jobs.map(j=>j.action),['load','loadLanguage','initialize']);assert.equal(port.jobs[0].payload.options.corePath,origin+'/ocr/v7/core');assert.equal(port.jobs[1].payload.options.langPath,origin+'/ocr/v7/lang');assert.equal(port.jobs[1].payload.options.cacheMethod,'none');assert.equal(port.jobs[1].payload.options.gzip,true);
 const read=ocr.read(new Uint8Array([1,2,3]),rectangle,'number');assert.ok(port.jobs.at(-1).payload.image instanceof Uint8Array);assert.equal(port.jobs.at(-1).payload.output.debug,false);port.reply('resolve',{text:'0',confidence:95});assert.deepEqual(await read,{text:'0',confidence:95});ocr.close();assert.equal(port.terminated,true);
});
test('initialization rejection terminates the worker and hides raw errors before any document is sent',async()=>{
 const port=new Port(),ocr=createOcrWorker(origin,new AbortController().signal,()=>port),done=ocr.initialize('kor');port.reply('reject','EXAMPLE_PRIVATE_PAYLOAD');await assert.rejects(done,error=>{assert.doesNotMatch(String(error),/EXAMPLE_PRIVATE/);return true;});assert.equal(port.terminated,true);assert.equal(port.jobs.some(j=>j.action==='recognize'),false);
});
test('stalled worker initialization times out; aborted recognition cannot accept a late private response',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const stalledPort=new Port(),stalled=createOcrWorker(origin,new AbortController().signal,()=>stalledPort),loading=stalled.initialize('kor');t.mock.timers.tick(OCR_JOB_TIMEOUT_MS);await assert.rejects(loading);assert.equal(stalledPort.terminated,true);
 const port=new Port(),controller=new AbortController(),ocr=createOcrWorker(origin,controller.signal,()=>port);await ready(port,ocr);const reading=ocr.read(new Uint8Array([1]),rectangle,'text');controller.abort();await assert.rejects(reading);assert.equal(port.terminated,true);port.reply('resolve',{text:'EXAMPLE_PRIVATE_PAYLOAD',confidence:100});assert.equal(port.listeners.size,0);
});
test('malformed origins, image URLs and invalid rectangles never start a document job',async()=>{
 for(const value of [origin+'/',origin+'/other','https://user:pass@demo.example.invalid','data:text/plain,example'])assert.throws(()=>ocrAssetPaths(value));
 const port=new Port(),ocr=createOcrWorker(origin,new AbortController().signal,()=>port);await ready(port,ocr);await assert.rejects(ocr.read('https://other.invalid/private.png' as any,rectangle,'text'));await assert.rejects(ocr.read(new Uint8Array([1]),{...rectangle,width:-1},'text'));assert.equal(port.jobs.length,3);ocr.close();
});
test('page OCR loads only the two shipped language models and requests coordinates without debug output',async()=>{
 const port=new Port(),ocr=createOcrWorker(origin,new AbortController().signal,()=>port);
 const loaded=ocr.initialize('kor+eng');
 for(let i=0;i<3;i++){port.reply();await flush();}await loaded;
 assert.deepEqual(port.jobs[1].payload.langs,['kor','eng']);
 assert.equal(port.jobs[1].payload.options.langPath,origin+'/ocr/v7/lang');
 const reading=ocr.readPage(new Uint8Array([1,2,3]));
 assert.deepEqual(port.jobs.at(-1).payload.output,{text:false,tsv:true,blocks:false,debug:false});
 port.reply('resolve',{tsv:'word-box-example'});assert.equal(await reading,'word-box-example');ocr.close();
});
