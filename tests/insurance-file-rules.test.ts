import assert from 'node:assert/strict';import test from 'node:test';import * as XLSX from 'xlsx';
import {insuranceTypesFromFileName} from '../app/hr/insurance-file-rules.ts';
import {detectWorkbookMetadata} from '../app/hr/workbook-metadata.ts';
import {inspectInsuranceWorkbook,parseInsuranceSheets} from '../app/hr/insurance-workbook.ts';
test('all four filename rules are independent of number/year ranges, missing headers and filename unicode',()=>{
 for(const [name,type] of [['건강','health'],['연금','pension'],['고용','employment'],['산재','accident']])for(const suffix of ['2401','2601','2611','3012','0000','9999','사본',''])for(const extension of ['csv','xls','xlsx']){
  const filename=`${name} ${suffix}.${extension}`;assert.deepEqual(insuranceTypesFromFileName(filename),[type]);assert.equal(detectWorkbookMetadata([],filename).type,type);
  assert.deepEqual(insuranceTypesFromFileName(filename.normalize('NFD')),[type]);
 }
 assert.deepEqual(insuranceTypesFromFileName('C:/건강/연금 2401.xlsx'),['pension']);assert.deepEqual(insuranceTypesFromFileName('건강 연금 2611.xlsx'),['health','pension']);assert.deepEqual(insuranceTypesFromFileName('내역.xlsx'),[]);
});
test('the exact eleven pension filenames resolve kind and month even if headers look like more than one insurance',()=>{
 const sheets=[{name:'내역',rows:[['성명','사용자부담금(원)','보험료합계(①+②+③)'],['검토가람',130,999]]}];
 for(let month=1;month<=11;month++)assert.deepEqual(detectWorkbookMetadata(sheets,`연금 26${String(month).padStart(2,'0')}.xlsx`),{type:'pension',month:`2026-${String(month).padStart(2,'0')}`,monthConflict:false});
 assert.equal(detectWorkbookMetadata(sheets,'연금 2401.xlsx').month,'2024-01');assert.equal(detectWorkbookMetadata(sheets,'연금 3012.xlsx').month,'2030-12');assert.equal(detectWorkbookMetadata(sheets,'연금 0000.xlsx').month,null);
 // A filename rule cannot bypass financial column validation.
 assert.equal(detectWorkbookMetadata(sheets,'고용 2601.xlsx').type,'employment');assert.throws(()=>parseInsuranceSheets(sheets,'2026-01','employment'));
});
test('real CSV XLS XLSX bytes keep filename categorization separate from the exact employer amount columns',async()=>{
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['성명','사용자부담금(원)','보험료합계(①+②+③)'],['검토가람',130,999]]),'내역');
 for(const extension of ['csv','xls','xlsx']){const bytes=extension==='csv'?new TextEncoder().encode(XLSX.utils.sheet_to_csv(wb.Sheets['내역'])):new Uint8Array(XLSX.write(wb,{type:'array',bookType:extension==='xls'?'biff8':'xlsx'}));
  const file=new File([bytes],`연금 2608.${extension}`),inspection=await inspectInsuranceWorkbook(file),meta=detectWorkbookMetadata(inspection.sheets,file.name);assert.deepEqual(meta,{type:'pension',month:'2026-08',monthConflict:false});
  assert.deepEqual(parseInsuranceSheets(inspection.sheets,meta.month!,meta.type!).people[0].source,{type:'pension',employee:0,employer:130});
 }
});
