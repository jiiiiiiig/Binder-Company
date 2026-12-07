import { strToU8,zipSync } from 'fflate';
import assert from 'node:assert/strict';
import test from 'node:test';
import { financeImportFingerprint,parseBankSheet,parseFinanceDate,parseFinanceWon,parseInvoiceSheet,type ImportSheet } from '../app/finance/import.ts';
import { FINANCE_IMPORT_LIMITS,readFinanceWorkbook,validateFinanceZip } from '../app/finance/workbook-reader.ts';

// Synthetic fixtures exercise documented aliases; they are not downloaded HomeTax/Shinhan specimens.
const invoiceHeaders=['작성일자','발급일자','승인번호','상호','사업자등록번호','공급가액','세액','합계금액','품목명','취소여부','수정여부'];
const invoiceRow=['2026-10-29','2026-10-30','202610291234567890123456','거래처','123-45-67890',100000,10000,110000,'용역','아니요',''];
const invoice=(rows:ImportSheet['rows']=[invoiceHeaders,invoiceRow]):ImportSheet=>({name:'합성 세금계산서',rows});
const bankHeaders=['거래일자','거래시간','적요','입금(원)','출금(원)','거래후 잔액','거래고유번호'];
const bank=(rows:ImportSheet['rows']=[bankHeaders,['2026.10.29','09:00:00','테스트 입금','1,100','0','2,200','0000123']]):ImportSheet=>({name:'합성 은행표',rows});

test('원 금액은 정수·부호·0을 보존하며 결측·불량 숫자를 0으로 바꾸지 않는다',()=>{
 for(const [input,expected] of [['₩ 1,234원',1234],['(1,234)',-1234],['-1,234',-1234],['0',0],['1000.00',1000]] as const)assert.equal(parseFinanceWon(input),expected);
 for(const input of ['',null,'1,23','1 234','123abc','10.5',true,Number.MAX_SAFE_INTEGER+1])assert.equal(parseFinanceWon(input),null);
 assert.equal(parseFinanceWon('',true),0);assert.equal(parseFinanceWon('-',true),0);
});

test('날짜는 로컬 달력으로 검증하고 Excel 날짜 체계를 구분한다',()=>{
 assert.equal(parseFinanceDate('20261029'),'2026-10-29');assert.equal(parseFinanceDate('2026년 10월 29일'),'2026-10-29');
 assert.equal(parseFinanceDate('2026.10.29 12:30:59'),'2026-10-29 12:30:59');
 assert.equal(parseFinanceDate('2026-02-29'),null);assert.equal(parseFinanceDate('2026-10-29 24:00'),null);
 assert.equal(parseFinanceDate('202611'),null);assert.equal(parseFinanceDate('2026101'),null);
 assert.equal(parseFinanceDate(60),null);assert.equal(parseFinanceDate(1),'1900-01-01');assert.equal(parseFinanceDate(0,'1904'),'1904-01-01');
 assert.equal(parseFinanceDate(1.5,'1904'),'1904-01-02 12:00:00');
});

test('제목·요약·빈 행 뒤의 세금계산서 제목과 행을 찾는다',()=>{
 const source=invoice([['2026년 하반기 매출 목록'],['합계금액',110000],[],invoiceHeaders,invoiceRow,[],['합계',null,null,null,null,100000,10000,110000]]);
 const parsed=parseInvoiceSheet(source,{direction:'sale'});
 assert.deepEqual(parsed.errors,[]);assert.equal(parsed.headerRow,4);assert.equal(parsed.rows.length,1);assert.equal(parsed.rows[0].rowNumber,5);
 assert.deepEqual(parsed.rows[0].errors,[]);assert.equal(parsed.rows[0].record?.totalAmount,110000);assert.equal(parsed.rows[0].record?.businessNumber,'1234567890');
 assert.deepEqual(source.rows[4],invoiceRow,'원본 행 불변');assert.equal(parsed.rows[0].record?.issueDate,'2026-10-29');
});

test('공급자·공급받는자 열은 선택한 매입·매출 방향으로만 해석한다',()=>{
 const source=invoice([['작성일자','공급자상호','공급받는자상호','공급가액','부가세','총액'],['2026-10-29','공급 회사','수요 회사',100,10,110]]);
 assert.equal(parseInvoiceSheet(source,{direction:'sale'}).rows[0].record?.counterparty,'수요 회사');
 assert.equal(parseInvoiceSheet(source,{direction:'purchase'}).rows[0].record?.counterparty,'공급 회사');
 assert.match(parseInvoiceSheet(source).errors.join(' '),/매출·매입/);
});

test('확인된 병합 제목만 상하 공급자 헤더에 사용한다',()=>{
 const source:ImportSheet={name:'병합 합성표',rows:[['작성일자','공급자',null,'공급받는자',null,'공급가액','세액','합계금액'],['작성일자','등록번호','상호','등록번호','상호','공급가액','세액','합계금액'],['2026-10-29','1111111111','공급 회사','2222222222','수요 회사',100,10,110]],merges:[{startRow:0,endRow:0,startColumn:1,endColumn:2},{startRow:0,endRow:0,startColumn:3,endColumn:4}]};
 const parsed=parseInvoiceSheet(source,{direction:'purchase'});assert.deepEqual(parsed.errors,[]);assert.equal(parsed.headerRow,2);assert.equal(parsed.rows[0].record?.counterparty,'공급 회사');
});

test('모호한 동일 제목·알 수 없는 양식은 열 매핑 전 저장 결과를 만들지 않는다',()=>{
 const source=invoice([['작성일자','상호','상호','공급가액','세액','합계금액'],['2026-10-29','A','B',100,10,110]]);
 const parsed=parseInvoiceSheet(source,{direction:'sale'});assert.equal(parsed.needsMapping,true);assert.equal(parsed.rows.length,0);
 const mapped=parseInvoiceSheet(source,{direction:'sale',headerRow:1,mapping:{counterpartyName:2}});assert.deepEqual(mapped.errors,[]);assert.equal(mapped.rows[0].record?.counterparty,'B');
 const unknown=invoice([['날짜정보','고객정보','금액1','금액2','금액3'],['2026-10-29','C',100,10,110]]);
 assert.equal(parseInvoiceSheet(unknown,{direction:'sale'}).needsMapping,true);
 assert.equal(parseInvoiceSheet(unknown,{direction:'sale',headerRow:1,mapping:{writtenDate:0,counterpartyName:1,supplyAmount:2,vatAmount:3,totalAmount:4}}).rows[0].record?.totalAmount,110);
});

test('수정계산서 음수·취소·당초번호를 원본대로 보존하고 억지 연결하지 않는다',()=>{
 const rows=invoice([invoiceHeaders,[...invoiceRow.slice(0,5),-100000,-10000,-110000,'환입','아니요','기재사항 착오정정'],[...invoiceRow.slice(0,5),100000,10000,110000,'취소','Y','']]);
 rows.rows[2][2]='202610291234567890123457';
 const parsed=parseInvoiceSheet(rows,{direction:'purchase'});assert.equal(parsed.rows[0].record?.kind,'credit');assert.equal(parsed.rows[0].record?.totalAmount,-110000);assert.equal(parsed.rows[0].record?.status,'issued');
 assert.equal(parsed.rows[1].record?.status,'canceled');assert.equal(parsed.rows[1].record?.totalAmount,110000,'취소 표시는 금액 부호를 임의로 변경하지 않는다');
});

test('세액 0은 허용하되 합계 불일치와 정밀도 잃은 승인번호는 막는다',()=>{
 const zero=[...invoiceRow];zero[6]=0;zero[7]=100000;
 assert.equal(parseInvoiceSheet(invoice([invoiceHeaders,zero]),{direction:'sale'}).rows[0].record?.vatAmount,0);
 const bad=[...invoiceRow];bad[7]=110001;assert.match(parseInvoiceSheet(invoice([invoiceHeaders,bad]),{direction:'sale'}).rows[0].errors.join(' '),/합계금액/);
 const unsafe=[...invoiceRow];unsafe[2]=Number("123456789012345678901234") as unknown as string;
 assert.match(parseInvoiceSheet(invoice([invoiceHeaders,unsafe]),{direction:'sale'}).rows[0].errors.join(' '),/자릿수/);
});

test('수식 결과가 없으면 확인 필요이고 캐시된 0은 실제 0으로 구분한다',()=>{
 const source=invoice();source.rows[1]=[...source.rows[1]];source.rows[1][5]={value:null,formula:'100000',unverified:true};
 const parsed=parseInvoiceSheet(source,{direction:'sale'});assert.equal(parsed.rows[0].record,undefined);assert.match(parsed.rows[0].errors.join(' '),/수식/);
 const cached=invoice([invoiceHeaders,[...invoiceRow.slice(0,6),{value:0,formula:'0',unverified:false},100000,'용역','아니요','']]);
 const row=parseInvoiceSheet(cached,{direction:'sale'}).rows[0];assert.equal(row.record?.vatAmount,0);assert.match(row.warnings.join(' '),/저장된 수식/);
});

test('승인번호 중복을 순서·원본 행 번호와 무관하게 검출한다',()=>{
 const parsed=parseInvoiceSheet(invoice([invoiceHeaders,invoiceRow,[...invoiceRow]]),{direction:'sale'});
 assert.equal(parsed.rows[1].duplicateOfRow,2);assert.match(parsed.rows[0].errors.join(' '),/중복 후보/);
 const shifted=parseInvoiceSheet(invoice([['제목'],invoiceHeaders,invoiceRow]),{direction:'sale'});
 assert.equal(parsed.rows[0].duplicateKey,shifted.rows[0].duplicateKey);
 assert.equal(financeImportFingerprint('invoice',['a|b','c']),financeImportFingerprint('invoice',['a|b','c']));
 assert.notEqual(financeImportFingerprint('invoice',['a|b','c']),financeImportFingerprint('invoice',['a','b|c']));
});

test('반복 제목·합계 행을 자료 거래로 등록하지 않는다',()=>{
 const parsed=parseInvoiceSheet(invoice([invoiceHeaders,invoiceRow,invoiceHeaders,['합계',null,null,null,null,100000,10000,110000]]),{direction:'sale'});
 assert.deepEqual(parsed.errors,[]);assert.equal(parsed.rows.length,1);assert.deepEqual(parsed.ignoredRows,[3,4]);
});

test('은행 표는 선택한 계좌와 날짜·입금·출금·잔액을 보존한다',()=>{
 const parsed=parseBankSheet(bank(),{accountId:'company-bank-1'});assert.deepEqual(parsed.errors,[]);assert.deepEqual(parsed.rows[0].errors,[]);
 assert.equal(parsed.rows[0].record?.amount,1100);assert.equal(parsed.rows[0].record?.occurredAt,'2026-10-29 09:00:00');assert.equal(parsed.rows[0].record?.bankReference,'0000123');
 assert.equal(parseBankSheet(bank(),{accountId:''}).rows.length,0);
});

test('다른 은행의 단일 금액·입출금 구분은 별도 열이 있을 때 인식한다',()=>{
 const source=bank([['거래일','입출금구분','거래금액','잔액','내용'],['2026-10-29','출금','1,000','20,000','결제']]);
 const parsed=parseBankSheet(source,{accountId:'A'});assert.deepEqual(parsed.errors,[]);assert.equal(parsed.rows[0].record?.amount,-1000);
 const signed=bank([['거래일','거래금액','내용'],['2026-10-29',-1000,'결제']]);
 assert.equal(parseBankSheet(signed,{accountId:'A'}).needsMapping,true);
 assert.equal(parseBankSheet(signed,{accountId:'A',signedAmount:true}).rows[0].record?.amount,-1000);
});

test('입출금 동시 입력·음수 열·소수 금액·알 수 없는 방향은 막는다',()=>{
 for(const [deposit,withdrawal] of [[100,200],[-100,0],[10.5,0],[0,0]]){
  const row=parseBankSheet(bank([bankHeaders,['2026-10-29','09:00:00','예시',deposit,withdrawal,1000,'X']]),{accountId:'A'}).rows[0];assert.equal(row.record,undefined);assert.ok(row.errors.length);
 }
 const source=bank([['거래일','입출금구분','거래금액'],['2026-10-29','정정',1000]]);
 assert.match(parseBankSheet(source,{accountId:'A'}).rows[0].errors.join(' '),/방향을 추측하지 않습니다/);
});

test('계좌 불일치·원화 아닌 자료·천원 단위는 자동 변환하지 않는다',()=>{
 const account=bank([['거래일','입금액','출금액','계좌번호'],['2026-10-29',1000,0,'111-22']]);
 assert.match(parseBankSheet(account,{accountId:'A',accountNumber:'999-22'}).rows[0].errors.join(' '),/계좌/);
 const foreign=bank([['거래일','입금액','출금액','통화'],['2026-10-29',1000,0,'USD']]);assert.equal(parseBankSheet(foreign,{accountId:'A'}).rows[0].record,undefined);
 const units=bank([['단위: 천원'],bankHeaders,['2026-10-29','09:00','적요',1000,0,2000,'X']]);assert.match(parseBankSheet(units,{accountId:'A'}).errors.join(' '),/원 단위가 아닙니다/);
});

test('은행 고유번호 및 계좌별 지문으로 중복 후보를 표시하되 아무 행도 버리지 않는다',()=>{
 const source=bank([bankHeaders,['2026-10-29','09:00','적요',1000,0,2000,'X'],['2026-10-30','10:00','다른 금액',2000,0,4000,'X']]);
 const parsed=parseBankSheet(source,{accountId:'A'});assert.equal(parsed.rows.length,2);assert.equal(parsed.rows[1].duplicateOfRow,2);
 assert.notEqual(parsed.rows[0].duplicateKey,parseBankSheet(source,{accountId:'B'}).rows[0].duplicateKey);
});

function file(name:string,content:Uint8Array){return {name,size:content.length,arrayBuffer:async()=>content.slice().buffer as ArrayBuffer};}
function syntheticXlsx(sheetXml:string,extra:Record<string,Uint8Array>={}){
 return zipSync({
  '[Content_Types].xml':strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
  '_rels/.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
  'xl/workbook.xml':strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="합성 표" sheetId="1" r:id="rId1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
  'xl/worksheets/sheet1.xml':strToU8(sheetXml),...extra,
 });
}
const xml=(body:string,dimension='A1:C2')=>`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="${dimension}"/><sheetData>${body}</sheetData></worksheet>`;

test('ZIP 메타데이터 크기·경로·매크로를 압축 해제 전에 검사한다',()=>{
 const bytes=syntheticXlsx(xml('<row r="1"><c r="A1" t="inlineStr"><is><t>합성</t></is></c></row>'));assert.ok(validateFinanceZip(bytes).entries>=5);
 assert.throws(()=>validateFinanceZip(syntheticXlsx(xml(''),{'../escape.xml':strToU8('x')})),/경로/);
 assert.throws(()=>validateFinanceZip(syntheticXlsx(xml(''),{'xl/vbaProject.bin':new Uint8Array([1])})),/매크로/);
 const bomb=bytes.slice(),view=new DataView(bomb.buffer);let offset=-1;for(let i=0;i<bomb.length-46;i++)if(view.getUint32(i,true)===0x02014b50){offset=i;break;}assert.ok(offset>=0);view.setUint32(offset+24,FINANCE_IMPORT_LIMITS.maxEntryBytes+1,true);
 assert.throws(()=>validateFinanceZip(bomb),/크기/);
});

test('CSV·HTML XLS는 문자열로 읽으며 셀 수식이나 웹 주소를 실행하지 않는다',async()=>{
 const originalFetch=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw new Error('network forbidden');};
 try{
  const csv=await readFinanceWorkbook(file('synthetic.csv',strToU8('거래일자,입금금액,출금금액,적요\r\n2026-10-29,1000,0,"=HYPERLINK(https://example.invalid)"')));
  assert.equal(csv.format,'csv');assert.equal(csv.sheets[0].rows[1][3],'=HYPERLINK(https://example.invalid)');
  const html=await readFinanceWorkbook(file('synthetic.xls',strToU8('<html><body><script>globalThis.__finance_import_executed=true</script><table><tr><td>작성일자</td><td>합계금액</td></tr><tr><td>2026-10-29</td><td>0</td></tr></table></body></html>')));
  assert.equal(html.format,'html-xls');assert.equal(html.sheets[0].rows[1][1],'0');assert.equal((globalThis as {__finance_import_executed?:boolean}).__finance_import_executed,undefined);assert.equal(calls,0);
 }finally{globalThis.fetch=originalFetch;}
});

test('XLSX의 수식은 캐시만 읽고 캐시가 없으면 미확인 셀을 유지한다',async()=>{
 const bytes=syntheticXlsx(xml('<row r="1"><c r="A1"><f>1+1</f><v>2</v></c><c r="B1"><f>HYPERLINK(&quot;https://example.invalid&quot;)</f></c><c r="C1"><v>0</v></c></row>'));
 const workbook=await readFinanceWorkbook(file('synthetic.xlsx',bytes));
 assert.deepEqual(workbook.sheets[0].rows[0][0],{value:2,formula:'1+1',unverified:false});
 assert.deepEqual(workbook.sheets[0].rows[0][1],{value:null,formula:'HYPERLINK("https://example.invalid")',unverified:true});assert.equal(workbook.sheets[0].rows[0][2],0);
});

test('잘못된 파일·전체 행수 초과를 조용히 잘라서 가져오지 않는다',async()=>{
 await assert.rejects(()=>readFinanceWorkbook(file('synthetic.pdf',strToU8('hello'))),/XLSX/);
 await assert.rejects(()=>readFinanceWorkbook({name:'too-large.csv',size:FINANCE_IMPORT_LIMITS.maxBytes+1,arrayBuffer:async()=>{throw new Error('must not read');}}),/20MB/);
 await assert.rejects(()=>readFinanceWorkbook(file('synthetic.xlsx',syntheticXlsx(xml('<row r="1"><c r="A1"><v>1</v></c></row>','A1:A50001')))),/50,000/);
});

test('합성 BIFF XLS의 실제 숫자·문자 셀을 로컬에서 읽고 식별자의 앞 0을 보존한다',async()=>{
 const XLSX=await import('xlsx'),workbook=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet([['거래일자','입금금액','출금금액','거래고유번호'],['2026-10-29',1000,0,123]]);
 sheet.D2.z='0000000';XLSX.utils.book_append_sheet(workbook,sheet,'합성 BIFF');
 const bytes=new Uint8Array(XLSX.write(workbook,{type:'array',bookType:'biff8'}));
 const result=await readFinanceWorkbook(file('synthetic-biff.xls',bytes));assert.equal(result.format,'xls');
 const parsed=parseBankSheet(result.sheets[0],{accountId:'A'});assert.equal(parsed.rows[0].record?.amount,1000);assert.equal(parsed.rows[0].record?.bankReference,'0000123');
});

test('같은 금액 열을 공급가·세액·합계 또는 입금·출금으로 중복 매핑할 수 없다',()=>{
 assert.match(parseInvoiceSheet(invoice(),{direction:'sale',mapping:{supplyAmount:5,vatAmount:5}}).errors.join(' '),/서로 다른 열/);
 assert.match(parseBankSheet(bank(),{accountId:'A',mapping:{deposit:3,withdrawal:3}}).errors.join(' '),/서로 다른 열/);
});

test('여러 시트의 위치와 1904 날짜 체계를 원본대로 읽는다',async()=>{
 const XLSX=await import('xlsx'),workbook=XLSX.utils.book_new();workbook.Workbook={WBProps:{date1904:true}};
 XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['거래일자','입금액','출금액'],[1,1000,0]]),'첫 시트');
 XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['빈 분류']]),'둘째 시트');
 const result=await readFinanceWorkbook(file('synthetic-multiple.xlsx',new Uint8Array(XLSX.write(workbook,{type:'array',bookType:'xlsx'}))));
 assert.equal(result.sheets.length,2);assert.equal(result.sheets[0].dateSystem,'1904');assert.equal(parseBankSheet(result.sheets[0],{accountId:'A'}).rows[0].record?.date,'1904-01-02');
});
