/** Local-only table interpretation. Source rows are retained; nothing is saved or matched here. */
export type ImportPrimitive=string|number|boolean|null;
export type ImportCell=ImportPrimitive|{value:ImportPrimitive;formula?:string;unverified?:boolean;error?:string;formattedIdentifier?:string};
export type ImportSheet={name:string;rows:ImportCell[][];dateSystem?:'1900'|'1904';merges?:{startRow:number;endRow:number;startColumn:number;endColumn:number}[];hidden?:boolean};
export type InvoiceColumns={writtenDate:number;issuedDate:number;approvalNumber:number;originalApprovalNumber:number;counterpartyName:number;businessNumber:number;supplierName:number;supplierBusinessNumber:number;buyerName:number;buyerBusinessNumber:number;supplyAmount:number;vatAmount:number;totalAmount:number;itemName:number;status:number;invoiceType:number;currency:number};
export type BankColumns={date:number;time:number;deposit:number;withdrawal:number;amount:number;transactionDirection:number;balance:number;description:number;counterpartyName:number;bankReference:number;accountNumber:number;currency:number};
export type ParsedInvoice={direction:'sale'|'purchase';issueDate:string;issuedDate?:string;approvalNumber?:string;originalApprovalNumber?:string;sourceInvoiceType?:string;sourceStatus?:string;counterparty:string;businessNumber?:string;itemName:string;supplyAmount:number;vatAmount:number;totalAmount:number;kind:'invoice'|'credit';status:'issued'|'canceled';sourceFingerprint:string};
export type ParsedBankTransaction={bankAccountId:string;date:string;occurredAt:string;deposit:number;withdrawal:number;amount:number;balance?:number;counterparty:string;memo:string;bankReference?:string;sourceFingerprint:string};
export type ParsedImportRow<T>={rowNumber:number;raw:ImportCell[];record?:T;errors:string[];warnings:string[];duplicateKey?:string;duplicateOfRow?:number};
export type ImportParseResult<T,C>={sheetName:string;headerRow:number|null;columns:Partial<C>;headers:string[];rows:ParsedImportRow<T>[];errors:string[];warnings:string[];needsMapping:boolean;ignoredRows:number[]};
export type InvoiceImportOptions={direction?:'sale'|'purchase';headerRow?:number;mapping?:Partial<InvoiceColumns>};
export type BankImportOptions={accountId:string;accountNumber?:string;headerRow?:number;mapping?:Partial<BankColumns>;signedAmount?:boolean};

export const INVOICE_COLUMN_LABELS:Record<keyof InvoiceColumns,string>={writtenDate:'작성일자',issuedDate:'발급일자',approvalNumber:'승인번호',originalApprovalNumber:'당초 승인번호',counterpartyName:'거래처 상호',businessNumber:'거래처 사업자등록번호',supplierName:'공급자 상호',supplierBusinessNumber:'공급자 등록번호',buyerName:'공급받는자 상호',buyerBusinessNumber:'공급받는자 등록번호',supplyAmount:'공급가액',vatAmount:'세액',totalAmount:'합계금액',itemName:'품목',status:'취소 상태',invoiceType:'계산서 종류',currency:'통화'};
export const BANK_COLUMN_LABELS:Record<keyof BankColumns,string>={date:'거래일자·일시',time:'거래시간',deposit:'입금금액',withdrawal:'출금금액',amount:'단일 거래금액',transactionDirection:'입출금 구분',balance:'거래후 잔액',description:'적요·기재내용',counterpartyName:'거래 상대방',bankReference:'은행 거래 고유번호',accountNumber:'계좌번호',currency:'통화'};

const invoiceAliases:Record<keyof InvoiceColumns,string[]>={
 writtenDate:['작성일자','작성일','작성년월일','작성날짜'],issuedDate:['발급일자','발행일자','발급일','발행일'],
 approvalNumber:['승인번호','전자세금계산서승인번호','전자계산서승인번호'],originalApprovalNumber:['당초승인번호','원승인번호','원본승인번호','당초전자세금계산서승인번호'],
 counterpartyName:['상호','거래처상호','거래처명','거래처','거래처상호명'],businessNumber:['사업자등록번호','등록번호','거래처등록번호','거래처사업자등록번호'],
 supplierName:['공급자상호','공급자상호명','공급자명'],supplierBusinessNumber:['공급자등록번호','공급자사업자등록번호','공급자등록번호종사업장번호'],
 buyerName:['공급받는자상호','공급받는자상호명','공급받는자명'],buyerBusinessNumber:['공급받는자등록번호','공급받는자사업자등록번호','공급받는자등록번호종사업장번호'],
 supplyAmount:['공급가액','공급금액'],vatAmount:['세액','부가세','부가가치세','부가세액'],totalAmount:['합계금액','총금액','합계액','총액','공급대가'],
 itemName:['품목','품목명','품목내용','내역'],status:['취소여부','취소상태','발급상태','상태'],invoiceType:['전자세금계산서종류','전자계산서종류','세금계산서종류','계산서종류','수정사유','수정여부'],currency:['통화','통화코드','거래통화'],
};
const bankAliases:Record<keyof BankColumns,string[]>={
 date:['거래일시','거래일자','거래일','거래날짜','일자','거래일자시간'],time:['거래시간','시간'],
 deposit:['입금금액','입금액','입금','맡기신금액','입금원화금액'],withdrawal:['출금금액','출금액','출금','찾으신금액','출금원화금액'],
 amount:['거래금액','입출금액','입출금금액','금액'],transactionDirection:['입출금구분','입출구분','거래구분','입금출금구분'],
 balance:['거래후잔액','거래후잔액금액','잔액','잔고'],description:['적요','기재내용','거래내용','통장기재내용','거래적요','내용'],
 counterpartyName:['거래상대방','상대방','거래처','보낸분받는분','보낸분받으신분','받는분','보낸분','거래점명상대방'],
 bankReference:['거래고유번호','거래번호','거래식별번호','이체확인번호','거래일련번호'],accountNumber:['계좌번호','조회계좌','입출금계좌번호'],currency:['통화','통화코드','거래통화'],
};

function primitive(cell:ImportCell|undefined):ImportPrimitive{return cell!==null&&typeof cell==='object'?cell.value:cell??null;}
function text(cell:ImportCell|undefined):string{if(cell!==null&&typeof cell==='object'&&cell.formattedIdentifier!==undefined)return cell.formattedIdentifier;const value=primitive(cell);return value===null?'':String(value).trim();}
function normalized(value:string){return value.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'').replace(/(?:금액|입금|출금|잔액|가액|세액)원$/u,match=>match.slice(0,-1)).toLowerCase();}
function hasValue(cell:ImportCell|undefined){return primitive(cell)!==null&&text(cell)!=='';}
function usable(cell:ImportCell|undefined,label:string,errors:string[],warnings:string[]){
 if(cell!==null&&typeof cell==='object'){
  if(cell.unverified||cell.error){errors.push(`${label}: 수식 결과 또는 셀 값을 확인할 수 없습니다.`);return false;}
  if(cell.formula)warnings.push(`${label}: 저장된 수식 결과만 읽었습니다. 원본의 최신 계산값인지 확인해주세요.`);
 }
 return true;
}

/** Integer KRW only. Do not silently remove arbitrary text, round decimals, or turn missing into zero. */
export function parseFinanceWon(cell:ImportCell|undefined,blankAsZero=false):number|null{
 const value=primitive(cell);
 if(value===null||typeof value==='string'&&!value.trim())return blankAsZero?0:null;
 if(typeof value==='number')return Number.isSafeInteger(value)?value:null;
 if(typeof value!=='string')return null;
 let input=value.trim().normalize('NFKC').replace(/−/g,'-');
 if(blankAsZero&&input==='-')return 0;
 let negative=false;
 if(/^\(.*\)$/.test(input)){negative=true;input=input.slice(1,-1).trim();}
 input=input.replace(/^(?:₩|KRW)\s*/i,'').replace(/\s*원$/,'').trim();
 if(negative&&/^[+-]/.test(input))return null;
 if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(input))return null;
 const amount=Number(input.replace(/,/g,''))*(negative?-1:1);
 return Number.isSafeInteger(amount)?amount:null;
}

function validDate(year:number,month:number,day:number){const date=new Date(Date.UTC(year,month-1,day));return year>=1900&&year<2200&&date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day;}
const two=(value:number)=>String(value).padStart(2,'0');
/** Local civil date/time; no browser timezone conversion. Excel's fictitious 1900-02-29 is rejected. */
export function parseFinanceDate(cell:ImportCell|undefined,dateSystem:'1900'|'1904'='1900'):string|null{
 const value=primitive(cell);
 if(typeof value==='number'){
  if(!Number.isFinite(value))return null;
  if(Number.isInteger(value)&&value>=19000101&&value<=22001231)return parseFinanceDate(String(value),dateSystem);
  const whole=Math.floor(value);if(value<0||value>110000||dateSystem==='1900'&&whole===60)return null;
  const serial=whole+(dateSystem==='1900'&&whole<60?1:0);
  const epoch=dateSystem==='1904'?Date.UTC(1904,0,1):Date.UTC(1899,11,30);
  const date=new Date(epoch+serial*86400000+Math.floor((value-whole)*86400+0.000001)*1000);
  const year=date.getUTCFullYear();if(year<1900||year>=2200)return null;
  const day=date.toISOString().slice(0,10),time=date.toISOString().slice(11,19);
  return value!==whole?`${day} ${time}`:day;
 }
 if(typeof value!=='string')return null;
 const input=value.trim();
 if(/^\d+$/.test(input)&&input.length!==8)return null;
 const match=/^(\d{4})(?:[-./]|년\s*)?(\d{2}|\d)(?:[-./]|월\s*)?(\d{2}|\d)(?:일)?(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:\s*[월화수목금토일](?:요일)?)?$/.exec(input);
 if(!match)return null;
 const [year,month,day]=match.slice(1,4).map(Number);if(!validDate(year,month,day))return null;
 const date=`${year}-${two(month)}-${two(day)}`;
 if(match[4]===undefined)return date;
 const hour=Number(match[4]),minute=Number(match[5]),second=Number(match[6]||0);
 return hour<24&&minute<60&&second<60?`${date} ${two(hour)}:${two(minute)}:${two(second)}`:null;
}

function parseTime(cell:ImportCell|undefined):string|null{
 const value=primitive(cell);
 if(typeof value==='number'&&value>=0&&value<1){const seconds=Math.round(value*86400);if(seconds>=86400)return null;return `${two(Math.floor(seconds/3600))}:${two(Math.floor(seconds/60)%60)}:${two(seconds%60)}`;}
 const match=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text(cell));
 if(!match)return null;const hour=Number(match[1]),minute=Number(match[2]),second=Number(match[3]||0);
 return hour<24&&minute<60&&second<60?`${two(hour)}:${two(minute)}:${two(second)}`:null;
}

/** Exact, collision-free canonical string; no AI, network, locale-sensitive hashes, or row-order salt. */
export function financeImportFingerprint(kind:string,parts:unknown[]):string{return `${kind}:v1:${JSON.stringify(parts)}`;}

type HeaderResult<C>={row:number|null;columns:Partial<C>;headers:string[];ambiguous:string[]};
function headerLabels(sheet:ImportSheet,row:number):string[]{
 const current=sheet.rows[row]||[];
 return current.map((cell,column)=>{
  const own=text(cell);if(!own)return '';
  const parent=sheet.merges?.find(merge=>merge.startRow===row-1&&merge.endRow<row&&merge.startColumn<=column&&column<=merge.endColumn);
  const group=parent?text(sheet.rows[parent.startRow]?.[parent.startColumn]):'';
  return /^(공급자|공급받는자)$/.test(group)&&!own.startsWith(group)?group+own:own;
 });
}
function findHeader<C extends object>(sheet:ImportSheet,aliases:Record<keyof C,string[]>,required:Array<keyof C>,manualRow?:number,mapping?:Partial<C>):HeaderResult<C>{
 const candidates:number[]=manualRow===undefined?Array.from({length:Math.min(60,sheet.rows.length)},(_,i)=>i):[manualRow-1];
 let best:HeaderResult<C>={row:null,columns:{},headers:[],ambiguous:[]},bestScore=-1,tied=false;
 for(const row of candidates){
  if(row<0||row>=sheet.rows.length)continue;
  const headers=headerLabels(sheet,row),columns:Partial<C>={},ambiguous:string[]=[];
  for(const field of Object.keys(aliases) as Array<keyof C>){
   const terms=aliases[field].map(normalized),matches=headers.flatMap((label,index)=>terms.includes(normalized(label))?[index]:[]);
   if(matches.length===1)columns[field]=matches[0] as C[keyof C];else if(matches.length>1)ambiguous.push(String(field));
  }
  Object.assign(columns,mapping);
  const score=required.filter(field=>columns[field]!==undefined).length*10+Object.keys(columns).length;
  if(score>bestScore){best={row:row+1,columns,headers,ambiguous};bestScore=score;tied=false;}
  else if(score===bestScore&&score>=20&&JSON.stringify(columns)!==JSON.stringify(best.columns))tied=true;
 }
 if(bestScore<20)return {row:null,columns:{},headers:[],ambiguous:[]};
 if(tied&&manualRow===undefined)best.ambiguous.push('headerRow');
 return best;
}

function mappedCell<C>(row:ImportCell[],columns:Partial<C>,field:keyof C):ImportCell|undefined{const index=columns[field];return typeof index==='number'?row[index]:undefined;}
function validateMapping<C>(columns:Partial<C>,width:number):string[]{
 const errors:string[]=[];
 for(const [field,index] of Object.entries(columns))if(!Number.isInteger(index)||Number(index)<0||Number(index)>=width)errors.push(`${field}: 열 번호가 올바르지 않습니다.`);
 return errors;
}
function ignoredRow<C>(row:ImportCell[],columns:Partial<C>,dateField:keyof C):boolean{
 if(row.every(cell=>!hasValue(cell)))return true;
 const date=text(mappedCell(row,columns,dateField));
 if(/^(작성일자|작성일|거래일자|거래일시|거래일|일자)$/.test(date))return true;
 const summary=/^(합계|총계|소계|총합계|거래내역합계|조회합계|입출금합계)$/;
 return (!date||summary.test(date))&&row.slice(0,4).some(cell=>summary.test(text(cell)));
}
function wrongUnit(sheet:ImportSheet,headerRow:number|null){return sheet.rows.slice(0,headerRow??10).flat().some(cell=>/단위\s*[:：]?\s*(천원|만원|백만원)|(?:금액|공급가액|세액)\s*\((?:천원|만원|백만원)\)/.test(text(cell)));}
function identifier(cell:ImportCell|undefined,label:string,errors:string[],warnings:string[]):string{
 if(!hasValue(cell))return '';
 if(!usable(cell,label,errors,warnings))return '';
 const value=primitive(cell);if(typeof value==='number'&&!Number.isSafeInteger(value)){errors.push(`${label}: 숫자로 저장되어 원래 자릿수를 복원할 수 없습니다. 텍스트로 된 원본이 필요합니다.`);return '';}
 return text(cell).replace(/\s/g,'');
}
function markDuplicates<T,C>(result:ImportParseResult<T,C>){
 const seen=new Map<string,ParsedImportRow<T>>();
 for(const row of result.rows){if(!row.record||!row.duplicateKey)continue;const previous=seen.get(row.duplicateKey);
  if(previous){row.duplicateOfRow=previous.rowNumber;row.errors.push(`${previous.rowNumber}행과 식별값이 같은 중복 후보입니다. 원본과 대조해 선택해주세요.`);previous.errors.push(`${row.rowNumber}행과 식별값이 같은 중복 후보입니다. 원본과 대조해 선택해주세요.`);}
  else seen.set(row.duplicateKey,row);
 }
}
function amountCell<C>(row:ImportCell[],columns:Partial<C>,field:keyof C,label:string,errors:string[],warnings:string[],blankAsZero=false){
 const cell=mappedCell(row,columns,field);if(!usable(cell,label,errors,warnings))return null;
 const amount=parseFinanceWon(cell,blankAsZero);if(amount===null)errors.push(`${label}: 원 단위 정수 금액을 확인해주세요.`);return amount;
}
function unverifiedMappedCells<C>(row:ImportCell[],columns:Partial<C>,errors:string[]){
 for(const [field,index] of Object.entries(columns)){
  const cell=row[Number(index)];if(cell!==null&&typeof cell==='object'&&(cell.unverified||cell.error))errors.push(`${field}: 결과가 없는 수식 또는 오류 셀은 저장할 수 없습니다.`);
 }
}

export function parseInvoiceSheet(sheet:ImportSheet,options:InvoiceImportOptions={}):ImportParseResult<ParsedInvoice,InvoiceColumns>{
 const header=findHeader(sheet,invoiceAliases,['writtenDate','supplyAmount','vatAmount','totalAmount'],options.headerRow,options.mapping);
 const columns={...header.columns};
 if(columns.counterpartyName===undefined){const target=options.direction==='sale'?'buyerName':'supplierName';if(columns[target]!==undefined)columns.counterpartyName=columns[target];}
 if(columns.businessNumber===undefined){const target=options.direction==='sale'?'buyerBusinessNumber':'supplierBusinessNumber';if(columns[target]!==undefined)columns.businessNumber=columns[target];}
 const result:ImportParseResult<ParsedInvoice,InvoiceColumns>={sheetName:sheet.name,headerRow:header.row,columns,headers:header.headers,rows:[],errors:[],warnings:[],needsMapping:false,ignoredRows:[]};
 if(!options.direction)result.errors.push('매출·매입 구분을 먼저 선택해주세요.');
 if(header.row===null)result.errors.push('금액·작성일자 제목 행을 찾지 못했습니다. 제목 행과 열을 직접 지정해주세요.');
 const missing=(['writtenDate','counterpartyName','supplyAmount','vatAmount','totalAmount'] as const).filter(field=>columns[field]===undefined);
 if(missing.length)result.errors.push(`열 확인 필요: ${missing.map(field=>INVOICE_COLUMN_LABELS[field]).join(', ')}`);
 const ambiguous=header.ambiguous.filter(field=>field==='headerRow'||options.mapping?.[field as keyof InvoiceColumns]===undefined);
 if(ambiguous.length)result.errors.push(`동일한 제목이 여러 개 있습니다: ${ambiguous.map(field=>INVOICE_COLUMN_LABELS[field as keyof InvoiceColumns]||'제목 행').join(', ')}. 직접 지정해주세요.`);
 result.errors.push(...validateMapping(columns,Math.max(0,...sheet.rows.map(row=>row.length))));
 const moneyColumns=[columns.supplyAmount,columns.vatAmount,columns.totalAmount].filter(column=>column!==undefined);
 if(new Set(moneyColumns).size!==moneyColumns.length)result.errors.push('공급가액·세액·합계금액은 서로 다른 열로 지정해주세요.');
 if(wrongUnit(sheet,header.row))result.errors.push('이 표는 원 단위가 아닙니다. 원 단위 원본을 사용해주세요.');
 result.needsMapping=header.row===null||missing.length>0||ambiguous.length>0;
 if(result.errors.length)return result;
 for(let index=header.row!;index<sheet.rows.length;index++){
  const raw=sheet.rows[index];if(ignoredRow(raw,columns,'writtenDate')){result.ignoredRows.push(index+1);continue;}
  const row:ParsedImportRow<ParsedInvoice>={rowNumber:index+1,raw,errors:[],warnings:[]},get=(field:keyof InvoiceColumns)=>mappedCell(raw,columns,field);
  unverifiedMappedCells(raw,columns,row.errors);
  const date=usable(get('writtenDate'),'작성일자',row.errors,row.warnings)?parseFinanceDate(get('writtenDate'),sheet.dateSystem):null;
  if(!date)row.errors.push('작성일자: 유효한 연·월·일을 확인해주세요.');
  const party=text(get('counterpartyName'));if(!party)row.errors.push('거래처 상호가 없습니다.');
  const supply=amountCell(raw,columns,'supplyAmount','공급가액',row.errors,row.warnings),vat=amountCell(raw,columns,'vatAmount','세액',row.errors,row.warnings),total=amountCell(raw,columns,'totalAmount','합계금액',row.errors,row.warnings);
  if(supply!==null&&vat!==null&&total!==null){
   if(!Number.isSafeInteger(supply+vat)||supply+vat!==total)row.errors.push('공급가액 + 세액과 합계금액이 다릅니다.');
   if(total===0)row.warnings.push('합계금액이 0원입니다. 원본의 수정·취소 내용을 확인해주세요.');
   if(supply*vat<0)row.warnings.push('공급가액과 세액의 부호가 다릅니다. 원본 그대로 보존했으니 확인해주세요.');
  }
  const approval=identifier(get('approvalNumber'),'승인번호',row.errors,row.warnings).replace(/-/g,''),original=identifier(get('originalApprovalNumber'),'당초 승인번호',row.errors,row.warnings).replace(/-/g,'');
  if(approval&&!/^\d{24}$/.test(approval))row.warnings.push('승인번호 형식이 일반적인 24자리 숫자와 다릅니다. 원본을 확인해주세요.');
  if(!approval)row.warnings.push('승인번호가 없어 날짜·거래처·금액·품목으로 중복 후보를 찾습니다. 별도 거래인지 확인해주세요.');
  const business=identifier(get('businessNumber'),'사업자등록번호',row.errors,row.warnings).replace(/-/g,'');
  if(business&&!/^\d{10}$/.test(business))row.warnings.push('사업자등록번호가 일부 가려졌거나 일반적인 형식과 다릅니다. 원본을 확인해주세요.');
  const currency=text(get('currency'));if(currency&&!/^(KRW|원|대한민국원)$/i.test(currency))row.errors.push('원화가 아닌 거래는 이 가져오기에서 처리할 수 없습니다.');
  const statusText=text(get('status')),invoiceType=text(get('invoiceType'));
  const cancellationColumn=columns.status!==undefined&&/^취소/.test(header.headers[columns.status]||'');
  const canceled=/^(취소|취소완료|발급취소|발행취소|canceled|cancelled)$/i.test(statusText)||cancellationColumn&&/^(Y|예|네|true)$/i.test(statusText);
  if(statusText&&!canceled&&!/^(정상|발급완료|발행완료|발급|정상발급|미취소|취소아님|아니오|아니요|N|issued)$/i.test(statusText))row.warnings.push(`상태 ‘${statusText}’는 자동 취소 처리하지 않았습니다. 확인해주세요.`);
  if(/수정|정정|환입|해제|취소|반품/.test(invoiceType)||original)row.warnings.push('수정·당초 계산서 연결은 원본을 확인해 직접 지정해주세요. 금액 부호는 바꾸지 않았습니다.');
  let issuedDate:string|undefined;
  if(hasValue(get('issuedDate'))){const issued=usable(get('issuedDate'),'발급일자',row.errors,row.warnings)?parseFinanceDate(get('issuedDate'),sheet.dateSystem):null;if(!issued)row.errors.push('발급일자를 확인해주세요.');else issuedDate=issued.slice(0,10);}
  if(!row.errors.length&&date&&supply!==null&&vat!==null&&total!==null){
   const item=text(get('itemName')),fingerprint=approval?financeImportFingerprint('invoice-approval',[approval]):financeImportFingerprint('invoice',[options.direction,date.slice(0,10),business,party,supply,vat,total,item]);
   if(!item)row.warnings.push('원본 품목명이 비어 있습니다. 등록 화면에는 ‘원본 품목 미기재’로 표시됩니다. 실제 품목은 이후 직접 입력해주세요.');
   row.record={direction:options.direction!,issueDate:date.slice(0,10),...(issuedDate?{issuedDate}:{}),...(approval?{approvalNumber:approval}:{}),...(original?{originalApprovalNumber:original}:{}),...(invoiceType?{sourceInvoiceType:invoiceType}:{}),...(statusText?{sourceStatus:statusText}:{}),counterparty:party,...(business?{businessNumber:business}:{}),itemName:item,supplyAmount:supply,vatAmount:vat,totalAmount:total,kind:total<0?'credit':'invoice',status:canceled?'canceled':'issued',sourceFingerprint:fingerprint};row.duplicateKey=fingerprint;
  }
  result.rows.push(row);
 }
 markDuplicates(result);return result;
}

export function parseBankSheet(sheet:ImportSheet,options:BankImportOptions):ImportParseResult<ParsedBankTransaction,BankColumns>{
 const header=findHeader(sheet,bankAliases,['date','deposit','withdrawal','amount','transactionDirection'],options.headerRow,options.mapping),columns=header.columns;
 const result:ImportParseResult<ParsedBankTransaction,BankColumns>={sheetName:sheet.name,headerRow:header.row,columns,headers:header.headers,rows:[],errors:[],warnings:[],needsMapping:false,ignoredRows:[]};
 if(!options.accountId.trim())result.errors.push('등록할 회사 계좌를 먼저 선택해주세요.');
 if(header.row===null)result.errors.push('거래일자·금액 제목 행을 찾지 못했습니다. 제목 행과 열을 직접 지정해주세요.');
 const separate=columns.deposit!==undefined&&columns.withdrawal!==undefined,single=columns.amount!==undefined&&(columns.transactionDirection!==undefined||options.signedAmount===true);
 if(columns.date===undefined)result.errors.push('거래일자 열을 지정해주세요.');
 if(!separate&&!single)result.errors.push('입금·출금 두 열 또는 금액·입출금 구분 열을 지정해주세요. 부호만 있는 금액은 직접 사용 여부를 선택해야 합니다.');
 const ambiguous=header.ambiguous.filter(field=>field==='headerRow'||options.mapping?.[field as keyof BankColumns]===undefined);
 if(ambiguous.length)result.errors.push(`동일한 제목이 여러 개 있습니다: ${ambiguous.map(field=>BANK_COLUMN_LABELS[field as keyof BankColumns]||'제목 행').join(', ')}. 직접 지정해주세요.`);
 result.errors.push(...validateMapping(columns,Math.max(0,...sheet.rows.map(row=>row.length))));
 if(separate&&columns.deposit===columns.withdrawal)result.errors.push('입금과 출금은 서로 다른 열로 지정해주세요.');
 if(wrongUnit(sheet,header.row))result.errors.push('이 표는 원 단위가 아닙니다. 원 단위 원본을 사용해주세요.');
 result.needsMapping=header.row===null||columns.date===undefined||!separate&&!single||ambiguous.length>0;
 if(result.errors.length)return result;
 for(let index=header.row!;index<sheet.rows.length;index++){
  const raw=sheet.rows[index];if(ignoredRow(raw,columns,'date')){result.ignoredRows.push(index+1);continue;}
  const row:ParsedImportRow<ParsedBankTransaction>={rowNumber:index+1,raw,errors:[],warnings:[]},get=(field:keyof BankColumns)=>mappedCell(raw,columns,field);
  unverifiedMappedCells(raw,columns,row.errors);
  let date=usable(get('date'),'거래일자',row.errors,row.warnings)?parseFinanceDate(get('date'),sheet.dateSystem):null;
  if(!date)row.errors.push('거래일자: 유효한 연·월·일을 확인해주세요.');
  if(hasValue(get('time'))){const time=usable(get('time'),'거래시간',row.errors,row.warnings)?parseTime(get('time')):null;if(!time)row.errors.push('거래시간을 확인해주세요.');else if(date){if(date.length>10&&date.slice(11)!==time)row.errors.push('거래일시와 별도 거래시간이 다릅니다.');else date=`${date.slice(0,10)} ${time}`;}}
  let deposit:number|null=0,withdrawal:number|null=0;
  if(separate){deposit=amountCell(raw,columns,'deposit','입금금액',row.errors,row.warnings,true);withdrawal=amountCell(raw,columns,'withdrawal','출금금액',row.errors,row.warnings,true);}
  else{
   const amount=amountCell(raw,columns,'amount','거래금액',row.errors,row.warnings);
   if(amount!==null){
    const dir=text(get('transactionDirection'));
    if(columns.transactionDirection!==undefined){
     if(amount<0)row.errors.push('구분 열이 있는 거래금액이 음수입니다. 정정·취소 원본을 확인해주세요.');
     else if(/^(입금|입|입금거래|예입|deposit)$/i.test(dir))deposit=amount;
     else if(/^(출금|출|출금거래|인출|withdrawal)$/i.test(dir))withdrawal=amount;
     else row.errors.push('입출금 구분을 확인해주세요. 거래 종류만으로 방향을 추측하지 않습니다.');
    }else if(options.signedAmount){deposit=Math.max(0,amount);withdrawal=Math.max(0,-amount);}
   }
  }
  if(deposit!==null&&withdrawal!==null){if(deposit<0||withdrawal<0)row.errors.push('입금·출금 열의 음수는 자동으로 뒤집지 않습니다. 원본의 정정 거래를 확인해주세요.');if(deposit>0&&withdrawal>0)row.errors.push('한 행에 입금과 출금이 모두 있습니다.');if(deposit===0&&withdrawal===0)row.errors.push('입출금액이 모두 0원 또는 빈칸입니다.');}
  let balance:number|undefined;
  if(hasValue(get('balance'))){const amount=amountCell(raw,columns,'balance','거래후 잔액',row.errors,row.warnings);if(amount!==null)balance=amount;}
  const currency=text(get('currency'));if(currency&&!/^(KRW|원|대한민국원)$/i.test(currency))row.errors.push('원화가 아닌 거래는 이 가져오기에서 처리할 수 없습니다.');
  if(options.accountNumber&&hasValue(get('accountNumber'))&&text(get('accountNumber')).replace(/[\s-]/g,'')!==options.accountNumber.replace(/[\s-]/g,''))row.errors.push('원본 계좌번호와 선택한 회사 계좌가 다릅니다.');
  const reference=identifier(get('bankReference'),'은행 거래 고유번호',row.errors,row.warnings),memo=text(get('description')),party=text(get('counterpartyName'));
  if(!reference)row.warnings.push('은행 고유번호가 없어 일시·금액·잔액·내용으로 중복 후보를 찾습니다. 같은 내용의 별도 거래인지 확인해주세요.');
  if(date&&date.length===10)row.warnings.push('거래시간이 없는 자료입니다. 같은 날 동일 거래의 중복 여부를 확인해주세요.');
  if(!memo&&!party)row.warnings.push('적요와 거래 상대방이 없습니다. 저장 전 거래 내용을 확인해주세요.');
  if(!row.errors.length&&date&&deposit!==null&&withdrawal!==null){
   const fingerprint=reference?financeImportFingerprint('bank-reference',[options.accountId,reference]):financeImportFingerprint('bank',[options.accountId,date,deposit,withdrawal,balance??null,memo,party]);
   row.record={bankAccountId:options.accountId,date:date.slice(0,10),occurredAt:date,deposit,withdrawal,amount:deposit-withdrawal,...(balance===undefined?{}:{balance}),counterparty:party,memo,...(reference?{bankReference:reference}:{}),sourceFingerprint:fingerprint};row.duplicateKey=fingerprint;
  }
  result.rows.push(row);
 }
 markDuplicates(result);return result;
}
