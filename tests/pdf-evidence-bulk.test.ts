import assert from 'node:assert/strict';import test from 'node:test';import {unzipSync} from 'fflate';
import {detectEvidenceMetadata} from '../app/hr/pdf-evidence-metadata.ts';
import {connectedEvidenceArchive} from '../app/hr/connected-evidence-archive.ts';
import type {PdfLayoutPage} from '../app/hr/pdf-layout.ts';import type {EvidenceOriginal} from '../app/hr/evidence-session.ts';
const page=(words:string[]):PdfLayoutPage=>({width:600,height:800,lines:[],text:words.map((text,index)=>({text,x:20,y:20+index*18,width:300,height:10}))});
test('PDF batch identifies four kinds and monthly headings without monetary parsing',()=>{
 for(const [title,type] of [['개인별건강보험고지산출내역','health'],['국민연금보험료결정내역','pension'],['(고용)근로자내역','employment'],['(산재)근로자내역','accident']])assert.deepEqual(detectEvidenceMetadata([page([title,'203001'])],'notice.pdf'),{type,month:'2030-01',monthConflict:false});
 assert.deepEqual(detectEvidenceMetadata([page(['개인별건강보험고지산출내역'])],'건강 3002.pdf'),{type:'health',month:'2030-02',monthConflict:false});
 assert.deepEqual(detectEvidenceMetadata([page(['국민연금보험료결정내역','203001'])],'연금 2030-02.pdf'),{type:'pension',month:null,monthConflict:true});
 assert.deepEqual(detectEvidenceMetadata([page(['분류 불명'])],'notice.pdf'),{type:null,month:null,monthConflict:false});
 const withBody=page(['(고용)근로자내역']);withBody.text.push({text:'203003',x:100,y:500,width:60,height:10});assert.equal(detectEvidenceMetadata([withBody],'notice.pdf').month,null);
 const labeled=page(['(고용)근로자내역']);labeled.text.push(...[['부과년도:',20],['2030년',100],['부과월:',200],['1월',270]].map(([text,x])=>({text:String(text),x:Number(x),y:76,width:60,height:10})));assert.equal(detectEvidenceMetadata([labeled],'employment.pdf').month,'2030-01');
});
const original=(month:string,type:EvidenceOriginal['type']):EvidenceOriginal=>({hash:month+type,bytes:new Uint8Array([1,2,3]),month,type,layout:{pages:[{width:600,height:800}],people:[],tables:[null],unidentifiedRows:0}});
test('many connected types/months produce one partial ZIP with no original, employee data or amounts',async()=>{
 const files=[original('2030-01','health'),original('2030-01','pension'),original('2030-02','employment'),original('2030-02','accident')],visited:string[]=[],generated:Uint8Array[]=[];
 const zip=await connectedEvidenceArchive({files,isCurrent:()=>true,mask:async file=>{visited.push(file.month+':'+file.type);const bytes=new TextEncoder().encode('%PDF-masked-'+file.type);generated.push(bytes);return bytes;}});
 assert.equal(visited.length,4);const unzipped=unzipSync(zip);assert.deepEqual(Object.keys(unzipped).sort(),['2030-01/건강.pdf','2030-01/연금.pdf','2030-02/고용.pdf','2030-02/산재.pdf'].sort());
 assert.ok(generated.every(bytes=>bytes.every(n=>n===0)));assert.ok(files.every(f=>f.bytes[0]===1));
 assert.ok(Object.keys(unzipped).every(name=>name.endsWith('.pdf')));
});
test('changed project/role/session, duplicate cells, oversized results or failed files cannot create a stale ZIP',async()=>{
 const files=[original('2030-01','health'),original('2030-02','health')];let active=true,calls=0;const bytes=new TextEncoder().encode('%PDF-masked');
 await assert.rejects(connectedEvidenceArchive({files,isCurrent:()=>active,mask:async()=>{calls++;active=false;return bytes;}}));assert.equal(calls,1);assert.ok(bytes.every(n=>n===0));
 await assert.rejects(connectedEvidenceArchive({files:[files[0],files[0]],isCurrent:()=>true,mask:async()=>new TextEncoder().encode('%PDF-masked')}));
 await assert.rejects(connectedEvidenceArchive({files,isCurrent:()=>true,maxBytes:5,mask:async()=>new TextEncoder().encode('%PDF-masked')}));
 await assert.rejects(connectedEvidenceArchive({files,isCurrent:()=>true,mask:async()=>{throw new Error('masked-only failure');}}));
 assert.ok(files.every(f=>f.bytes[0]===1));
});
