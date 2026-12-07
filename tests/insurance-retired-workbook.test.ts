import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { inspectInsuranceWorkbook,noticeFromWorkbook,parseInsuranceSheets } from '../app/hr/insurance-workbook.ts';
import type { InsuranceNotice } from '../app/hr/insurance.ts';
import { priorRetirementMatcher } from '../app/hr/workbook-employees.ts';
import { registerWorkbook,type WorkbookRepository } from '../app/hr/workbook-registration.ts';
const employees=[{id:'left',name:'검토가람',left:'2030-07'},{id:'active',name:'검토나래',left:null}],month='2030-07';
const rows=[['성명','건강보험 고지보험료','요양보험 고지보험료'],['검토가람','not-money','not-money'],['검토가람',1,2],['검토나래',120,16]];
const parse=(input=rows,staff:import('../app/hr/workbook-employees.ts').WorkbookEmployee[]=employees,links:import('../app/hr/name-links.ts').InsuranceNameLink[]=[])=>({...parseInsuranceSheets([{name:'내역',rows:input}],month,'health',{skipName:priorRetirementMatcher(month,staff,links)}),hash:'b'.repeat(64)});
test('CSV XLS XLSX skip duplicate prior-month leavers before reading their amounts; active rows continue',async()=>{
 const ws=XLSX.utils.aoa_to_sheet(rows),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'내역');
 for(const extension of ['csv','xls','xlsx']){const bytes=extension==='csv'?new TextEncoder().encode(XLSX.utils.sheet_to_csv(ws)):new Uint8Array(XLSX.write(wb,{type:'array',bookType:extension==='xls'?'biff8':'xlsx'})),file=new File([bytes],`건강 3007.${extension}`),inspection=await inspectInsuranceWorkbook(file);const parsed=parseInsuranceSheets(inspection.sheets,month,'health',{skipName:priorRetirementMatcher(month,employees,[])});assert.equal(parsed.skippedInactive,2);assert.equal(parsed.people.length,1);assert.equal(parsed.people[0].name,'검토나래');assert.deepEqual(parsed.people[0].source,{type:'health',healthBilledTotal:120,careBilledTotal:16});}
});
test('last working month/future/unknown dates and active/ambiguous duplicates never disappear',()=>{
 for(const left of ['2030-08','2031-01',null,undefined,'bad-date'])assert.throws(()=>parse(rows,[{...employees[0],left},employees[1]]));
 assert.throws(()=>parse([...rows,['검토나래',1,2]]));
 const shared=[...employees,{id:'namesake',name:'검토가람',left:null}];assert.equal(priorRetirementMatcher(month,shared,[{documentName:'검토가람',employeeId:'left'}])('검토가람'),false);
 const aliased=rows.map(row=>row[0]==='검토가람'?['확인별칭',...row.slice(1)]:row);assert.equal(parse(aliased,employees,[{documentName:'확인별칭',employeeId:'left'}]).skippedInactive,2);assert.throws(()=>parse(aliased));
});
test('preloaded registry is reused, all-retired files do not write, and prior entries stay preserved on reimport',async()=>{
 let notices:InsuranceNotice[]=[],writes=0,nameLoads=0,reviews=0;const repository:WorkbookRepository={load:async()=>structuredClone(notices),loadNames:async()=>{nameLoads++;return [];},save:async(notice,version)=>{assert.equal(version,notices[0]?.version||0);writes++;notices=[structuredClone(notice)];return notice;}};
 const initialLinks=await repository.loadNames(),book=parse();assert.equal(await registerWorkbook({workbook:book,employees,repository,initialLinks,active:()=>true,onNotices:()=>{},review:async()=>assert.fail('Known active rows should register')}),'saved');assert.equal(nameLoads,1);assert.equal(notices[0].entries.length,1);assert.equal(notices[0].entries[0].employeeId,'active');
 const inactive=parse(rows.slice(0,3));assert.equal(inactive.people.length,0);assert.equal(await registerWorkbook({workbook:inactive,employees,repository,active:()=>true,onNotices:()=>{},review:async()=>assert.fail()}),'skipped');assert.equal(writes,1);
 const prior={...parseInsuranceSheets([{name:'内訳',rows:[rows[0],['검토가람',90,12],['검토나래',120,16]]}],month,'health'),hash:'a'.repeat(64)};notices=[noticeFromWorkbook(prior,{'row-1':'left','row-2':'active'},employees,1)];
 assert.equal(await registerWorkbook({workbook:book,employees,repository,active:()=>true,onNotices:()=>{},review:async()=>assert.fail('Unchanged live rows preserve omitted retired rows')}),'kept');assert.equal(writes,1);assert.equal(notices[0].entries.length,2);
 const changed=parse([rows[0],rows[1],rows[2],['검토나래',200,20]]);assert.equal(await registerWorkbook({workbook:changed,employees,repository,active:()=>true,onNotices:()=>{},review:async draft=>{reviews++;return {action:'apply',mapping:draft.mapping};}}),'saved');assert.equal(reviews,1);assert.equal(notices[0].entries.length,2);assert.deepEqual(notices[0].entries.find(e=>e.employeeId==='left')?.source,{type:'health',healthBilledTotal:90,careBilledTotal:12});assert.deepEqual(notices[0].entries.find(e=>e.employeeId==='active')?.source,{type:'health',healthBilledTotal:200,careBilledTotal:20});
});
