import { strToU8,zipSync } from 'fflate';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import type { ImportSheet } from '../app/finance/import.ts';
import { noticeFromWorkbook,parseInsuranceSheets,readInsuranceWorkbook } from '../app/hr/insurance-workbook.ts';
import { contributionTotals,splitNoticeAmounts,type InsuranceNotice } from '../app/hr/insurance.ts';
import { insuranceNameMapping } from '../app/hr/name-links.ts';
const sheet=(rows:ImportSheet['rows'],merges:ImportSheet['merges']=[])=>({name:'보험내역',rows,merges});
const parse=(rows:ImportSheet['rows'],type:import('../app/hr/insurance.ts').InsuranceType)=>parseInsuranceSheets([sheet(rows)],'2030-01',type);
test('pension reads employer contribution only, accepts blank zero and negative refunds',()=>{
 const result=parse([['성명','연금보험료','사용자부담금(원)'],['검토가람',900,130],['검토나래',800,null],['검토다온',700,'(20)']],'pension');
 assert.deepEqual(result.people.map(p=>p.source),[{type:'pension',employee:0,employer:130},{type:'pension',employee:0,employer:0},{type:'pension',employee:0,employer:-20}]);
});
test('health follows repeated billed headers in two merged sections after column movement',()=>{
 const rows=[['기타','성명','건강보험',null,'장기요양보험',null],['코드',null,'산출보험료','고지보험료','산출보험료','고지보험료'],['x','검토가람',9999,120,8888,16],['x','검토나래',9999,'',8888,'-']];
 const result=parseInsuranceSheets([sheet(rows,[{startRow:0,endRow:1,startColumn:1,endColumn:1},{startRow:0,endRow:0,startColumn:2,endColumn:3},{startRow:0,endRow:0,startColumn:4,endColumn:5}])],'2030-01','health');
 assert.deepEqual(result.people.map(p=>p.source),[{type:'health',healthBilledTotal:120,careBilledTotal:16},{type:'health',healthBilledTotal:0,careBilledTotal:0}]);
 // Labels identify care even if the whole sections are reordered.
 const reverse=parse([['성명','요양보험 고지보험료','건강보험 고지보험료'],['검토가람',16,120]],'health');assert.deepEqual(reverse.people[0].source,{type:'health',healthBilledTotal:120,careBilledTotal:16});
});
test('health uses two billed columns in left-to-right order when section labels are absent',()=>{
 const cells:ImportSheet['rows'][number]=Array(29).fill(null);cells[2]='성명';cells[13]='고지보험료';cells[26]='고지보험료';const row:ImportSheet['rows'][number]=Array(29).fill(null);row[2]='검토가람';row[13]=100;row[26]=13;
 assert.deepEqual(parse([cells,row],'health').people[0].source,{type:'health',healthBilledTotal:100,careBilledTotal:13});
 assert.throws(()=>parse([['성명','고지보험료','고지보험료','고지보험료'],['검토가람',1,2,3]],'health'));
});
test('employment uses both employer subcolumns under a merged total, not the worker or combined grand total',()=>{
 const rows=[['성명','보험료합계(①+②+③)',null,null], [null,'근로자실업\n급여보험료','사업주실업\n급여보험료','사업주고안\n직능보험료'], ['검토가람',90,100,30],['검토나래','',null,20]];
 const parsed=parseInsuranceSheets([sheet(rows,[{startRow:0,endRow:1,startColumn:0,endColumn:0},{startRow:0,endRow:0,startColumn:1,endColumn:3}])],'2030-01','employment');
 assert.equal(contributionTotals(splitNoticeAmounts(parsed.people[0].source).amounts).employer,130);assert.equal(contributionTotals(splitNoticeAmounts(parsed.people[1].source).amounts).employer,20);
});
test('CSV, BIFF XLS and XLSX all select the final employer pair in four repeated groups',async()=>{
 const rows:ImportSheet['rows'][number][]=[['고용보험 내역'],['순번','기호','성명','산정보험료(해당월①)',null,null,null,'재산정보험료(해당년도②)',null,null,null,'정산보수총액','정산보험료(③)',null,null,null,'보험료합계(①+②+③)',null,null,null],['번호','코드',null,'근로자실업\n급여보험료','사업주실업\n급여보험료','사업주고안\n직능보험료','합계','근로자실업\n급여보험료','사업주실업\n급여보험료','사업주고안\n직능보험료','합계',null,'근로자실업\n급여보험료','사업주실업\n급여보험료','사업주고안\n직능보험료','합계','근로자실업\n급여보험료','사업주실업\n급여보험료','사업주고안\n직능보험료','합계'],[1,'id','검토가람',10,11,12,33,20,21,22,63,999,30,31,32,93,60,63,66,189],[null,null,null],[2,'id2','검토나래',40,41,42,123,50,51,52,153,999,60,61,62,183,150,null,'',150]];
 const ws=XLSX.utils.aoa_to_sheet(rows);ws['!merges']=[{s:{r:1,c:2},e:{r:2,c:2}},...[3,7,12,16].map(c=>({s:{r:1,c},e:{r:1,c:c+3}}))];
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'고용');
 for(const extension of ['csv','xls','xlsx']){
  const bytes=extension==='csv'?new TextEncoder().encode(XLSX.utils.sheet_to_csv(ws)):new Uint8Array(XLSX.write(wb,{bookType:extension==='xls'?'biff8':'xlsx',type:'array'}));
  const parsed=await readInsuranceWorkbook(new File([bytes],`고용.${extension}`),'2030-01','employment');
  assert.deepEqual(parsed.people.map(p=>p.source),[{type:'employment',employeeUnemployment:60,employerUnemployment:63,employerSupport:66},{type:'employment',employeeUnemployment:150,employerUnemployment:0,employerSupport:0}]);
  assert.deepEqual(parsed.people.map(p=>contributionTotals(splitNoticeAmounts(p.source).amounts).employer),[129,0]);
 }
});
test('accident reads the combined employer bill once including optional wage-claim breakdown',()=>{
 const parsed=parse([['근로자명','보험료합계(①+②+③)','임금채권부담금'],['검토가람',180,20]],'accident');assert.equal(contributionTotals(splitNoticeAmounts(parsed.people[0].source).amounts).employer,180);
});
test('blank rows do not error, unnamed rows are reported for preservation, malformed amounts and duplicate names reject',()=>{
 const result=parse([['성명','사용자부담금(원)'],[null,null],['',200],['검토가람',''],['합계',100]],'pension');assert.equal(result.people.length,1);assert.equal(result.skippedUnnamed,1);
 for(const amount of ['unreadable',1.5,{value:0,formula:'SUM(A1)',unverified:true}])assert.throws(()=>parse([['성명','사용자부담금(원)'],['검토가람',amount]],'pension'));
 assert.throws(()=>parse([['성명','사용자부담금(원)'],['검토가람',1],['검토가람',2]],'pension'));
 assert.throws(()=>parse([['성명','사용자부담금(천원)'],['검토가람',1]],'pension'));
});
test('name registry maps stable IDs; employer-only imports preserve existing personal shares',()=>{
 const parsed={...parse([['성명','사용자부담금(원)'],['문서가람',130]],'pension'),hash:'b'.repeat(64)},employees=[{id:'staff-a',name:'검토가람'}],mapping=insuranceNameMapping(parsed.people,employees,[{documentName:'문서가람',employeeId:'staff-a'}]);
 const previous:InsuranceNotice={id:'prior',version:1,type:'pension',month:'2030-01',uploadedAt:'2030-01-01',sourceHash:'a'.repeat(64),entries:[{employeeId:'staff-a',employeeName:'검토가람',source:{type:'pension',employee:90,employer:90}}]};
 const notice=noticeFromWorkbook(parsed,mapping,employees,2,previous);assert.deepEqual(notice.entries[0].source,{type:'pension',employee:90,employer:130});assert.equal(notice.sourceHash,parsed.hash);
 assert.throws(()=>noticeFromWorkbook(parsed,{},employees,2));
});
test('real XLSX bytes are read locally without evaluating formulas or uploading original contents',async()=>{
 const xml=`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:C2"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>성명</t></is></c><c r="B1" t="inlineStr"><is><t>연금보험료</t></is></c><c r="C1" t="inlineStr"><is><t>사용자부담금(원)</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>검토가람</t></is></c><c r="B2"><v>999</v></c><c r="C2"><v>130</v></c></row></sheetData></worksheet>`;
 const parts={'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>','_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>','xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="연금" sheetId="1" r:id="rId1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':xml};
 const bytes=zipSync(Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,strToU8(v)]))),file=new File([bytes],'연금.xlsx');const result=await readInsuranceWorkbook(file,'2030-01','pension');assert.equal(result.people[0].source.type,'pension');assert.equal(contributionTotals(splitNoticeAmounts(result.people[0].source).amounts).employer,130);assert.match(result.hash,/^[a-f0-9]{64}$/);
});
