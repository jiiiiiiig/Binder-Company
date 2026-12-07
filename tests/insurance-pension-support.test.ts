import assert from 'node:assert/strict';import test from 'node:test';import * as XLSX from 'xlsx';
import {parseInsuranceSheets,readInsuranceWorkbook} from '../app/hr/insurance-workbook.ts';
import {detectWorkbookMetadata} from '../app/hr/workbook-metadata.ts';
import type {ImportSheet} from '../app/finance/import.ts';
function example():ImportSheet{
 return {name:'내역',rows:[['가입자별 내역'],[],['순번','연금보험료 대상자',null,'보험료지원금 공제 전',null,null,null,'보험료지원금 공제 후(대상자만 표기)',null],[null,'성명','생년월일','기준소득월액(원)','연금보험료(원)','근로자기여금(원)','사용자부담금(원)','근로자기여금(원)','사용자부담금(원)'],[1,'검토가람','',9999,9999,90,130,null,null],[2,'검토나래','',9999,9999,240,260,150,180],[3,'검토다온','',9999,9999,360,390,0,0],[4,'검토라온','',9999,9999,480,520,-10,-20],[5,'검토마루','',9999,9999,'',null,'',null],[],[null,null,null,null,null,null,null,null,20]],merges:[{startRow:0,endRow:0,startColumn:0,endColumn:8},{startRow:2,endRow:2,startColumn:1,endColumn:2},{startRow:2,endRow:2,startColumn:3,endColumn:6},{startRow:2,endRow:2,startColumn:7,endColumn:8},{startRow:2,endRow:3,startColumn:0,endColumn:0}]};
}
const expected=[{type:'pension',employee:90,employer:130},{type:'pension',employee:150,employer:180},{type:'pension',employee:0,employer:0},{type:'pension',employee:-10,employer:-20},{type:'pension',employee:0,employer:0}];
test('pension distinguishes support-before/after repeated headers per person and preserves explicit zero/refund',()=>{
 const sheet=example(),parsed=parseInsuranceSheets([sheet],'2030-01','pension');assert.deepEqual(parsed.people.map(p=>p.source),expected);assert.equal(parsed.skippedUnnamed,1);assert.equal(parsed.optionalColumn,true);assert.equal(parsed.columns.length,2);
 assert.deepEqual(detectWorkbookMetadata([sheet],'연금 3001.xlsx'),{type:'pension',month:'2030-01',monthConflict:false});
});
test('actual CSV XLS XLSX bytes resolve merged or sparse pension support groups without fixed column letters',async()=>{
 const sheet=example(),ws=XLSX.utils.aoa_to_sheet(sheet.rows);ws['!merges']=sheet.merges!.map(m=>({s:{r:m.startRow,c:m.startColumn},e:{r:m.endRow,c:m.endColumn}}));const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'내역');
 for(const extension of ['csv','xls','xlsx']){const bytes=extension==='csv'?new TextEncoder().encode(XLSX.utils.sheet_to_csv(ws)):new Uint8Array(XLSX.write(wb,{type:'array',bookType:extension==='xls'?'biff8':'xlsx'}));const parsed=await readInsuranceWorkbook(new File([bytes],`연금 3001.${extension}`),'2030-01','pension');assert.deepEqual(parsed.people.map(p=>p.source),expected);assert.equal(parsed.skippedUnnamed,1);}
 const moved=example();moved.rows=moved.rows.map(row=>[null,null,...row]);moved.merges=moved.merges!.map(m=>({...m,startColumn:m.startColumn+2,endColumn:m.endColumn+2}));assert.deepEqual(parseInsuranceSheets([moved],'2030-01','pension').people.map(p=>p.source),expected);
});
test('unsupported repeated employer headers and invalid populated adjustment cells never become a healthy zero',()=>{
 assert.throws(()=>parseInsuranceSheets([{name:'내역',rows:[['성명','사용자부담금(원)','사용자부담금(원)'],['검토가람',1,2]]}],'2030-01','pension'));
 for(const bad of ['금액오류',{value:null,formula:'SUM(A1)',unverified:true},{value:0,error:'error',unverified:true}]){const sheet=example();sheet.rows[4][8]=bad;assert.throws(()=>parseInsuranceSheets([sheet],'2030-01','pension'));}
 const sheet=example();sheet.rows[2][7]='보험료지원금 공제 후(천원)';assert.throws(()=>parseInsuranceSheets([sheet],'2030-01','pension'));
});
