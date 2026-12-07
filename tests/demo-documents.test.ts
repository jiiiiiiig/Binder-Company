import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,access,cp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {getDocument,OPS} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {readAllPdfPages} from '../app/hr/pdf-geometry.ts';
import {detectInsuranceType,parseInsuranceLayout} from '../app/hr/pdf-layout.ts';
import {insuranceNameMapping} from '../app/hr/name-links.ts';
import {validateNotice,type InsuranceNotice} from '../app/hr/insurance.ts';
import {prepareDemoDocuments} from '../build/demo-documents.mjs';
import {showcasePeople,showcaseAdditions} from '../scripts/demo-showcase.mjs';
import {assertValidFinanceData} from '../app/finance/model.ts';
const sha=(bytes:any)=>createHash('sha256').update(bytes).digest('hex');
const root=process.cwd(),review=JSON.parse(await readFile('config/demo-documents.json','utf8'));
const employees=showcasePeople.map((p:any)=>({id:p.id,name:p.name})),names=showcasePeople.map((p:any)=>({documentName:p.documentName,employeeId:p.id}));
const parsedFixtures:any[]=[];
test('48 real example PDFs parse through the normal reader and confirmed name registry',async()=>{
 for(const item of review.files){
  const bytes=await readFile(resolve('config/demo-documents',item.file));assert.equal(sha(bytes),item.sha256);
  const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:true});
  try{const pdf=await task.promise,pages=await readAllPdfPages(pdf,OPS),type=detectInsuranceType(pages),parsed=parseInsuranceLayout(pages,type);assert.equal(type,item.type);assert.equal(parsed.month,item.month);assert.equal(parsed.people.length,12);assert.deepEqual(new Set(parsed.people.map(p=>p.name)),new Set(showcasePeople.map((p:any)=>p.documentName)));
   const mapping=insuranceNameMapping(parsed.people,employees,names);assert.equal(new Set(Object.values(mapping)).size,12);
   const notice:InsuranceNotice={id:item.sha256,version:1,month:item.month,type,sourceHash:item.sha256,uploadedAt:'2026-01-01T00:00:00Z',entries:parsed.people.map(p=>{const e=employees.find((e:any)=>e.id===mapping[p.key])!;return {employeeId:e.id,employeeName:e.name,sourceRow:p.key,source:p.source};})};validateNotice(notice);parsedFixtures.push({item,bytes,parsed,mapping,notice});
  }finally{await task.destroy();}
 }
 assert.equal(parsedFixtures.length,48);
});
test('showcase names and finance references are unique and visible labels contain no fixture jargon',()=>{
 const data=showcaseAdditions();assert.equal(data.employees.length,12);assert.equal(new Set(data.employees.map((e:any)=>e.name)).size,12);assert.equal(new Set(showcasePeople.map((e:any)=>e.documentName)).size,12);
 assertValidFinanceData({schemaVersion:1,...data.finance,creditOffsets:[],attachments:[]});
 const visible=[...showcasePeople.map((p:any)=>p.name),...showcasePeople.map((p:any)=>p.documentName),...data.projects.map((p:any)=>p.alias),...data.finance.contracts.flatMap((c:any)=>[c.name,c.counterparty,...c.requiredDocuments])];assert.doesNotMatch(visible.join(' '),/합성|synthetic/i);
});
test('only demo builds receive the reviewed example PDFs',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'binder-example-assets-'));
 const demo=await prepareDemoDocuments(root,resolve(dir,'demo'),'demo');assert.equal(demo.copied.length,49);assert.equal(demo.catalogSha256,review.catalogSha256);
 for(const target of ['production','preview','local']){const output=resolve(dir,target),result=await prepareDemoDocuments(root,output,target);assert.deepEqual(result,{copied:[],catalogSha256:''});await assert.rejects(access(resolve(output,'demo-documents/catalog.json')));}
 const changed=resolve(dir,'changed');await cp(resolve(root,'config'),resolve(changed,'config'),{recursive:true});await writeFile(resolve(changed,'config/demo-documents',review.files[0].file),'unreviewed');await assert.rejects(prepareDemoDocuments(changed,resolve(dir,'rejected'),'demo'));
});
