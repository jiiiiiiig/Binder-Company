import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { restoreDemoEvidence } from '../app/hr/demo-evidence.ts';
import { EvidenceSession,type EvidenceOriginal } from '../app/hr/evidence-session.ts';
const review=JSON.parse(readFileSync('config/demo-documents.json','utf8')),catalog=readFileSync('config/demo-documents/catalog.json');
const empty={pages:[{width:320,height:200}],people:[],tables:[null],unidentifiedRows:0};
const read=async(file:File,month:string,type:import('../app/hr/insurance.ts').InsuranceType):Promise<EvidenceOriginal>=>({bytes:new Uint8Array(await file.arrayBuffer()),hash:'verified-public-file',month,type,layout:empty});
const transport=async(url:RequestInfo|URL)=>new Response(String(url).endsWith('catalog.json')?catalog:readFileSync('config/demo-documents/'+new URL(String(url)).pathname.split('/').at(-1)));
test('demo evidence needs no notices, preserves selected PDFs, and never restores into operating targets',async()=>{
 const originals=new EvidenceSession(),selected={bytes:new Uint8Array([1,2]),hash:'user-selected-unrelated-to-excel',month:'2026-01',type:'health' as const,layout:empty};originals.put(selected);
 const input={target:'demo',origin:'https://demo.example.invalid',catalogSha256:review.catalogSha256,active:()=>true,originals,read,transport};
 assert.equal(await restoreDemoEvidence(input),47);assert.equal(originals.get('2026-01','health'),selected);assert.equal(originals.entries().length,48);assert.equal(await restoreDemoEvidence(input),0);
 for(const target of ['production','preview','local'])assert.equal(await restoreDemoEvidence({...input,target,transport:async()=>assert.fail('Must not fetch operating originals')}),0);
});
test('logout during a demo PDF read erases the unread result and never puts it into session',async()=>{
 let active=true;const originals=new EvidenceSession();let discarded:EvidenceOriginal|undefined;
 assert.equal(await restoreDemoEvidence({target:'demo',origin:'https://demo.example.invalid',catalogSha256:review.catalogSha256,active:()=>active,originals,read:async(...args)=>{discarded=await read(...args);active=false;return discarded;},transport}),0);
 assert.equal(originals.entries().length,0);assert.ok(discarded?.bytes.every(n=>n===0));
});
