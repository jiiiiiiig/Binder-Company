import assert from 'node:assert/strict';import test from 'node:test';
import {detectWorkbookMetadata} from '../app/hr/workbook-metadata.ts';
import {registerWorkbook,type WorkbookRepository,type WorkbookReview,type WorkbookDecision} from '../app/hr/workbook-registration.ts';
import {runUploadQueue} from '../app/hr/upload-queue.ts';
import {noticeFromWorkbook,type InsuranceWorkbook} from '../app/hr/insurance-workbook.ts';
import type {InsuranceNotice} from '../app/hr/insurance.ts';import type {InsuranceNameLink} from '../app/hr/name-links.ts';
const employees=[{id:'a',name:'검토가람'}];
function book(month='2030-01',amount=130,name='검토가람'):InsuranceWorkbook{return {month,type:'pension',hash:'b'.repeat(64),columns:['사용자부담금(원)'],people:[{key:'row-1',name,source:{type:'pension',employee:0,employer:amount}}],optionalColumn:false,skippedUnnamed:0};}
function store(initial:InsuranceNotice[]=[]){
 const state={notices:structuredClone(initial),names:[] as InsuranceNameLink[],writes:0};
 const repository:WorkbookRepository={load:async()=>structuredClone(state.notices),loadNames:async()=>structuredClone(state.names),save:async(notice,version,choices)=>{
  const previous=state.notices.find(n=>n.month===notice.month&&n.type===notice.type);assert.equal(previous?.version||0,version);state.writes++;
  for(const choice of choices){state.names=state.names.filter(n=>n.documentName!==choice.documentName);state.names.push({documentName:choice.documentName,employeeId:choice.employeeId});}
  state.notices=[...state.notices.filter(n=>n.month!==notice.month||n.type!==notice.type),notice];return structuredClone(notice);
 }};
 return {state,repository};
}
const pension=[{name:'보험',rows:[['성명','사용자부담금(원)'],['검토가람',130]]}];
test('month/kind auto routing uses actual headers and explicit full or short monthly file names',()=>{
 for(const filename of ['보험 2030-01.xlsx','203001 연금.xls','연금 3001.csv'])assert.deepEqual(detectWorkbookMetadata(pension,filename),{type:'pension',month:'2030-01',monthConflict:false});
 assert.deepEqual(detectWorkbookMetadata(pension,'보험.xlsx'),{type:'pension',month:null,monthConflict:false});
 const named=[{name:'보험',rows:[['고지년월','203002'],...pension[0].rows]}];assert.deepEqual(detectWorkbookMetadata(named,'보험.xlsx'),{type:'pension',month:'2030-02',monthConflict:false});
 assert.deepEqual(detectWorkbookMetadata(named,'연금 2030-01.xlsx'),{type:'pension',month:null,monthConflict:true});
 // A resident/date-like value below the header never becomes a billing month.
 assert.equal(detectWorkbookMetadata([{name:'보험',rows:[...pension[0].rows,['203003',99]]}],'보험.xlsx').month,null);
});
test('employment is not mistaken for accident by the shared final-total caption; mixed kinds require confirmation',()=>{
 const employment={name:'고용',rows:[['성명','보험료합계(①+②+③)',null,null],[null,'근로자실업급여보험료','사업주실업급여보험료','사업주고안직능보험료'],['검토가람',100,100,30]],merges:[{startRow:0,endRow:1,startColumn:0,endColumn:0},{startRow:0,endRow:0,startColumn:1,endColumn:3}]};
 assert.equal(detectWorkbookMetadata([employment],'고용 203001.xlsx').type,'employment');assert.equal(detectWorkbookMetadata([...pension,employment],'보험 203001.xlsx').type,null);
});
test('one selected batch automatically saves multiple months without a per-file review',async()=>{
 const {state,repository}=store();const files=[book('2030-01'),book('2030-02'),book('2030-03')].map(workbook=>({name:workbook.month+'.xlsx',workbook}));
 const results=await runUploadQueue(files,file=>registerWorkbook({workbook:file.workbook,employees,repository,active:()=>true,onNotices:()=>{},review:async()=>assert.fail('Known new rows must not require manual approval')}),()=>false,()=>{});
 assert.equal(state.writes,3);assert.deepEqual(results.map(r=>r.outcome),['saved','saved','saved']);assert.equal(state.notices.length,3);
});
test('changed amounts pause all following files until a decision and skip preserves the saved prior value',async()=>{
 const previous=noticeFromWorkbook(book(),{'row-1':'a'},employees,1),{state,repository}=store([previous]);let decide!:(choice:WorkbookDecision)=>void,opened!:(draft:WorkbookReview)=>void;
 const waiting=new Promise<WorkbookReview>(resolve=>{opened=resolve;});
 const files=[{name:'changed',workbook:book('2030-01',150)},{name:'later',workbook:book('2030-02')}];
 const pending=runUploadQueue(files,file=>registerWorkbook({workbook:file.workbook,employees,repository,active:()=>true,onNotices:()=>{},review:draft=>{opened(draft);return new Promise(resolve=>{decide=resolve;});}}),()=>false,()=>{});
 const draft=await waiting;assert.equal(draft.reason,'changes');assert.equal(state.writes,0);assert.equal(state.notices.length,1);
 decide({action:'skip',mapping:draft.mapping});const results=await pending;assert.deepEqual(results.map(r=>r.outcome),['kept','saved']);assert.equal(state.notices[0].entries[0].source.type,'pension');assert.deepEqual(state.notices[0].entries[0].source,{type:'pension',employee:0,employer:130});
});
test('a confirmed alias is saved atomically once and reused by the next file in the same batch',async()=>{
 const {state,repository}=store();let reviews=0;
 for(const month of ['2030-01','2030-02'])assert.equal(await registerWorkbook({workbook:book(month,130,'문서가람'),employees,repository,active:()=>true,onNotices:()=>{},review:async()=>{reviews++;return {action:'apply',mapping:{'row-1':'a'}};}}),'saved');
 assert.equal(reviews,1);assert.equal(state.writes,2);assert.deepEqual(state.names,[{documentName:'문서가람',employeeId:'a'}]);
});
test('a colleague save during review forces fresh review; stop/revoked access cannot write later files',async()=>{
 const previous=noticeFromWorkbook(book(),{'row-1':'a'},employees,1),{state,repository}=store([previous]);let reviews=0;
 const result=await registerWorkbook({workbook:book('2030-01',150),employees,repository,active:()=>true,onNotices:()=>{},review:async draft=>{reviews++;if(reviews===1){state.notices=[noticeFromWorkbook(book('2030-01',190),{'row-1':'a'},employees,2)];return {action:'apply',mapping:draft.mapping};}assert.equal(draft.reason,'concurrent');return {action:'skip',mapping:draft.mapping};}});
 assert.equal(result,'kept');assert.equal(reviews,2);assert.equal(state.writes,0);assert.deepEqual(state.notices[0].entries[0].source,{type:'pension',employee:0,employer:190});
 let active=true;const outcome=await registerWorkbook({workbook:book('2030-01',150),employees,repository,active:()=>active,onNotices:()=>{},review:async d=>{active=false;return {action:'apply',mapping:d.mapping};}});assert.equal(outcome,'stopped');assert.equal(state.writes,0);
});
