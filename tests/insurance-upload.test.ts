import assert from 'node:assert/strict';
import {test} from 'node:test';
import {unzipSync} from 'fflate';
import {detectInsuranceType,type PdfLayoutPage} from '../app/hr/pdf-layout.ts';
import {runUploadQueue,type UploadOutcome} from '../app/hr/upload-queue.ts';
import {evidenceZip} from '../app/hr/evidence-zip.ts';
const page=(text:string):PdfLayoutPage=>({width:600,height:800,text:[{text,x:0,y:0,width:200,height:10}],lines:[]});
test('bulk identifies all four kinds from PDF contents, not filenames; mixed and unknown documents fail closed',()=>{
 for(const [text,type] of [['개인별 건강보험 고지 산출내역','health'],['국민연금보험료 결정내역 통보서','pension'],['(고용)근로자내역','employment'],['(산재)근로자내역','accident']])assert.equal(detectInsuranceType([page(text)]),type);
 assert.equal(detectInsuranceType([page('표지'),page('(산재)근로자내역')]),'accident');
 assert.throws(()=>detectInsuranceType([page('보험 자료')]),/확인하지 못/);
 assert.throws(()=>detectInsuranceType([page('(고용)근로자내역'),page('(산재)근로자내역')]),/여러 보험 종류/);
});
test('bulk processes only selected files and pauses completely until a changed-file review is settled',async()=>{
 const visited:string[]=[],progress:number[]=[];let settle!:(value:UploadOutcome)=>void;
 const review=new Promise<UploadOutcome>(resolve=>{settle=resolve;});
 const pending=runUploadQueue([{name:'아무이름.pdf'},{name:'다른이름.pdf'}],async(file,index)=>{visited.push(file.name);return index===0?await review:'saved';},()=>false,index=>progress.push(index));
 await Promise.resolve();assert.deepEqual(visited,['아무이름.pdf']);assert.deepEqual(progress,[0]);
 settle('kept');assert.deepEqual((await pending).map(r=>r.outcome),['kept','saved']);assert.equal(visited.length,2);
});
test('one unreadable file does not erase or block other selected files, and cancel skips the remaining queue',async()=>{
 const files=[{name:'bad.pdf'},{name:'valid.pdf'},{name:'later.pdf'}];
 const results=await runUploadQueue(files,async(_,index)=>{if(index===0)throw Error('wrong format');return index===1?'saved':'linked';},()=>false,()=>{});
 assert.deepEqual(results.map(r=>r.outcome),['failed','saved','linked']);assert.equal(results[0].error,'wrong format');
 const canceled=await runUploadQueue(files,async()=> 'stopped',()=>false,()=>{});assert.equal(canceled.length,1);
 let stop=false;const stopped=await runUploadQueue(files,async()=>{stop=true;return 'saved';},()=>stop,()=>{});assert.equal(stopped.length,1);
});
test('monthly evidence archive has exactly four PDF files and no JSON or metadata file',()=>{
 const results=['건강·장기요양','국민연금','고용보험','산재보험'].map(label=>({label,bytes:new TextEncoder().encode('%PDF-example')}));
 const files=unzipSync(evidenceZip('2026-09',results));assert.equal(Object.keys(files).length,4);
 assert.ok(Object.keys(files).every(name=>name.startsWith('9월/')&&name.endsWith('.pdf')));
 assert.deepEqual(files['9월/건강 2609.pdf'],results[0].bytes);
 assert.throws(()=>evidenceZip('2026-09',results.slice(0,3)),/4개 보험/);
});
