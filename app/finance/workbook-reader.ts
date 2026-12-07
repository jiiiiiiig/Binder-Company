import type {ImportCell,ImportPrimitive,ImportSheet} from './import.ts';
import {unzipSync,strFromU8} from 'fflate';

export const FINANCE_IMPORT_LIMITS={maxBytes:20*1024*1024,maxRows:50000,maxColumns:128,maxCells:1000000,maxSheets:20,maxZipEntries:2048,maxUncompressedBytes:100*1024*1024,maxEntryBytes:32*1024*1024,maxCompressionRatio:500} as const;
export type FinanceWorkbookInput={name:string;size?:number;arrayBuffer():Promise<ArrayBuffer>};
export type FinanceWorkbookResult={fileName:string;format:'xlsx'|'xls'|'csv'|'html-xls';sheets:ImportSheet[];warnings:string[]};

function requireBytes(bytes:Uint8Array){if(!bytes.byteLength)throw new Error('빈 파일입니다.');if(bytes.byteLength>FINANCE_IMPORT_LIMITS.maxBytes)throw new Error('파일은 20MB 이하만 읽을 수 있습니다. 나누어 내려받아주세요.');}
function signature(bytes:Uint8Array,values:number[]){return values.every((value,index)=>bytes[index]===value);}

/** Check ZIP central directory before handing any compressed workbook to a parser. No extraction or paths are written. */
export function validateFinanceZip(bytes:Uint8Array):{entries:number;uncompressedBytes:number;externalLinks:boolean}{
 requireBytes(bytes);const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let end=-1;for(let offset=bytes.length-22;offset>=Math.max(0,bytes.length-65557);offset--)if(view.getUint32(offset,true)===0x06054b50){end=offset;break;}
 if(end<0)throw new Error('Excel ZIP 구조를 확인할 수 없습니다. 원본 파일을 다시 내려받아주세요.');
 const disk=view.getUint16(end+4,true),directoryDisk=view.getUint16(end+6,true),diskEntries=view.getUint16(end+8,true),entries=view.getUint16(end+10,true),size=view.getUint32(end+12,true),start=view.getUint32(end+16,true),commentLength=view.getUint16(end+20,true);
 if(disk||directoryDisk||diskEntries!==entries||entries===0xffff||start===0xffffffff||size===0xffffffff||end+22+commentLength!==bytes.length||start+size>end)throw new Error('분할·ZIP64 또는 손상된 Excel 파일은 지원하지 않습니다.');
 if(!entries||entries>FINANCE_IMPORT_LIMITS.maxZipEntries)throw new Error('Excel 내부 파일 수가 허용 범위를 넘었습니다.');
 const names=new Set<string>();let offset=start,total=0,externalLinks=false;
 for(let i=0;i<entries;i++){
  if(offset+46>start+size||view.getUint32(offset,true)!==0x02014b50)throw new Error('Excel 내부 목록이 손상되었습니다.');
  const flags=view.getUint16(offset+8,true),method=view.getUint16(offset+10,true),compressed=view.getUint32(offset+20,true),uncompressed=view.getUint32(offset+24,true),nameLength=view.getUint16(offset+28,true),extraLength=view.getUint16(offset+30,true),entryCommentLength=view.getUint16(offset+32,true),local=view.getUint32(offset+42,true);
  if(offset+46+nameLength+extraLength+entryCommentLength>start+size)throw new Error('Excel 내부 파일 길이가 올바르지 않습니다.');
  const name=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(offset+46,offset+46+nameLength));
  if(!name||name.includes('\\')||name.startsWith('/')||name.split('/').some(part=>part==='..')||names.has(name))throw new Error('Excel 내부 경로가 올바르지 않거나 중복되었습니다.');names.add(name);
  if(flags&1||![0,8].includes(method)||compressed===0xffffffff||uncompressed===0xffffffff)throw new Error('암호화되었거나 지원하지 않는 압축 형식입니다.');
  if(uncompressed>FINANCE_IMPORT_LIMITS.maxEntryBytes||uncompressed>1024*1024&&uncompressed/Math.max(1,compressed)>FINANCE_IMPORT_LIMITS.maxCompressionRatio)throw new Error('Excel 압축 해제 크기·압축률이 허용 범위를 넘었습니다.');
  total+=uncompressed;if(total>FINANCE_IMPORT_LIMITS.maxUncompressedBytes)throw new Error('Excel 압축 해제 총 크기가 100MB를 넘습니다.');
  if(local+30>start||view.getUint32(local,true)!==0x04034b50)throw new Error('Excel 내부 파일 위치가 올바르지 않습니다.');
  const localNameLength=view.getUint16(local+26,true),localExtraLength=view.getUint16(local+28,true);
  if(local+30+localNameLength+localExtraLength+compressed>start)throw new Error('Excel 압축 파일 범위가 올바르지 않습니다.');
  const localName=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(local+30,local+30+localNameLength));
  if(localName!==name||view.getUint16(local+8,true)!==method)throw new Error('Excel 내부 파일 목록이 일치하지 않습니다.');
  if(/(?:^|\/)vbaProject\.bin$/i.test(name))throw new Error('매크로 포함 파일은 지원하지 않습니다. 일반 Excel 파일로 다시 내려받아주세요.');
  if(/(?:^|\/)externalLinks\//i.test(name))externalLinks=true;
  offset+=46+nameLength+extraLength+entryCommentLength;
 }
 if(offset!==start+size||!names.has('[Content_Types].xml')||!names.has('xl/workbook.xml'))throw new Error('일반 XLSX 통합 문서가 아닙니다.');
 return {entries,uncompressedBytes:total,externalLinks};
}

function textFile(bytes:Uint8Array,warnings:string[]):string{
 if(signature(bytes,[0xff,0xfe]))return new TextDecoder('utf-16le',{fatal:true}).decode(bytes.subarray(2));
 if(signature(bytes,[0xfe,0xff]))return new TextDecoder('utf-16be',{fatal:true}).decode(bytes.subarray(2));
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');}
 catch{try{const decoded=new TextDecoder('euc-kr',{fatal:true}).decode(bytes);warnings.push('한국어 CP949/EUC-KR 문자로 읽었습니다. 거래처·적요가 원본과 같은지 확인해주세요.');return decoded;}catch{throw new Error('텍스트 인코딩을 읽지 못했습니다. UTF-8 CSV 또는 Excel로 다시 내려받아주세요.');}}
}

function xmlAttribute(attributes:string,name:string):string|undefined{
 const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 return new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes)?.slice(1).find(value=>value!==undefined);
}
/** SheetJS can synthesize 0 for a formula with no <v>; verify actual cached-value presence independently. */
function xlsxFormulaCaches(bytes:Uint8Array):Array<Map<string,boolean>>{
 const parts=unzipSync(bytes,{filter:entry=>entry.name==='xl/workbook.xml'||entry.name==='xl/_rels/workbook.xml.rels'||/^xl\/worksheets\/[^/]+\.xml$/.test(entry.name)});
 const xml=(name:string)=>{const value=parts[name]?strFromU8(parts[name]):'';if(/<!ENTITY\b|<!DOCTYPE\b/i.test(value))throw new Error('외부 문서 선언이 있는 Excel XML은 읽지 않습니다.');return value;};
 const workbook=xml('xl/workbook.xml'),relationships=xml('xl/_rels/workbook.xml.rels'),targets=new Map<string,string>();
 for(const match of relationships.matchAll(/<(?:[\w.-]+:)?Relationship\b([^>]*?)\/?\s*>/g)){
  const id=xmlAttribute(match[1],'Id'),target=xmlAttribute(match[1],'Target');if(!id||!target||xmlAttribute(match[1],'TargetMode')==='External')continue;
  if(/^[a-z][a-z0-9+.-]*:/i.test(target))continue;
  const path:string[]=[];for(const part of (target.startsWith('/')?target.slice(1):'xl/'+target).split('/')){if(part==='..')path.pop();else if(part&&part!=='.')path.push(part);}
  targets.set(id,path.join('/'));
 }
 return [...workbook.matchAll(/<(?:[\w.-]+:)?sheet\b([^>]*?)\/?\s*>/g)].map(sheet=>{
  const id=xmlAttribute(sheet[1],'r:id'),path=id?targets.get(id):undefined,cache=new Map<string,boolean>();
  if(!path)return cache;
  for(const cell of xml(path).matchAll(/<(?:[\w.-]+:)?c\b([^>]*?)>([\s\S]*?)<\/(?:[\w.-]+:)?c\s*>/g)){
   const address=xmlAttribute(cell[1],'r');if(!address||!/<(?:[\w.-]+:)?f(?:\s|\/?>)/.test(cell[2]))continue;
   const value=/<(?:[\w.-]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?v\s*>/.exec(cell[2]);cache.set(address,!!value&&value[1].trim()!=='');
  }
  return cache;
 });
}

/** Browser-local parsing only: no formula evaluation, DOM attachment, URLs, AI, uploads or persistence. */
export async function readFinanceWorkbook(file:FinanceWorkbookInput):Promise<FinanceWorkbookResult>{
 if(file.size!==undefined&&file.size>FINANCE_IMPORT_LIMITS.maxBytes)throw new Error('파일은 20MB 이하만 읽을 수 있습니다.');
 const extension=/\.([^.]+)$/.exec(file.name)?.[1].toLowerCase();
 if(!['xlsx','xls','csv'].includes(extension||''))throw new Error('XLSX, XLS, CSV 파일을 선택해주세요.');
 const bytes=new Uint8Array(await file.arrayBuffer());requireBytes(bytes);
 const warnings:string[]=[];let format:FinanceWorkbookResult['format'],input:Uint8Array|string=bytes;
 if(signature(bytes,[0x50,0x4b,0x03,0x04])){const zip=validateFinanceZip(bytes);format='xlsx';if(zip.externalLinks)warnings.push('외부 참조가 있는 문서입니다. 외부 파일·주소에 접속하지 않고 저장된 셀 값만 읽습니다.');}
 else if(signature(bytes,[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])){format='xls';}
 else{
  input=textFile(bytes,warnings);
  if(/<\s*(?:html|table)\b/i.test(input.slice(0,8192))){format='html-xls';if(!/<\s*table\b/i.test(input))throw new Error('HTML 표를 찾지 못했습니다.');}
  else if(extension==='csv'&&/[,;\t\r\n]/.test(input)){format='csv';}
  else throw new Error('지원하는 Excel·CSV 표 구조가 아닙니다. 원본을 다시 내려받아주세요.');
  if(/<!ENTITY\b|<!DOCTYPE[^>]*\b(?:SYSTEM|PUBLIC)\b/i.test(input))throw new Error('외부 문서 선언이 있는 파일은 읽지 않습니다.');
 }
 const XLSX=await import('xlsx');
 const caches=format==='xlsx'?xlsxFormulaCaches(bytes):[];
 const workbook=XLSX.read(input,{type:typeof input==='string'?'string':'array',raw:true,dense:false,cellFormula:true,sheetStubs:true,cellHTML:false,cellText:false,cellNF:true,cellStyles:false,cellDates:false,bookVBA:false,bookDeps:false,bookFiles:false,sheetRows:FINANCE_IMPORT_LIMITS.maxRows+1,WTF:true});
 if(workbook.SheetNames.length>FINANCE_IMPORT_LIMITS.maxSheets)throw new Error('시트는 20개 이하만 읽을 수 있습니다. 필요한 시트만 담긴 파일로 내려받아주세요.');
 const dateSystem=workbook.Workbook?.WBProps?.date1904?'1904':'1900';
 let cellCount=0,totalRows=0,formulaCount=0;
 const sheets:ImportSheet[]=workbook.SheetNames.map((name,index)=>{
  const sheet=workbook.Sheets[name];if(String(sheet['!type'])==='macro')throw new Error('매크로 시트는 읽지 않습니다.');
  const ref=sheet['!fullref']||sheet['!ref'];if(!ref)return {name,rows:[],dateSystem};
  const range=XLSX.utils.decode_range(ref);
  if(range.e.r+1>FINANCE_IMPORT_LIMITS.maxRows||range.e.c+1>FINANCE_IMPORT_LIMITS.maxColumns)throw new Error(`${name}: 50,000행·128열을 넘는 시트는 나누어 내려받아주세요.`);
  totalRows+=range.e.r+1;if(totalRows>FINANCE_IMPORT_LIMITS.maxRows)throw new Error('전체 시트의 행 수가 50,000개를 넘습니다.');
  const rows:ImportCell[][]=Array.from({length:range.e.r+1},()=>[]);
  for(const [address,cell] of Object.entries(sheet)){
   if(address.startsWith('!')||!cell||typeof cell!=='object')continue;
   const location=XLSX.utils.decode_cell(address);if(location.r>range.e.r||location.c>range.e.c)throw new Error('시트 범위 밖에 데이터가 있습니다. 원본을 확인해주세요.');
   if(++cellCount>FINANCE_IMPORT_LIMITS.maxCells)throw new Error('읽을 셀 수가 1,000,000개를 넘습니다.');
   const value=(typeof cell.v==='string'||typeof cell.v==='number'||typeof cell.v==='boolean')?cell.v:null;
   if(typeof value==='string'&&value.length>32767)throw new Error('셀 하나의 내용이 허용 길이를 넘습니다.');
   const formattedIdentifier=typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&typeof cell.z==='string'&&/^0{2,40}$/.test(cell.z)?String(value).padStart(cell.z.length,'0'):undefined;
   let imported:ImportCell=formattedIdentifier===undefined?value:{value,formattedIdentifier};
   if(cell.t==='e')imported={value:null,error:String(cell.w||cell.v||'Excel 오류'),unverified:true};
   else if(cell.f){formulaCount++;const verified=format==='xlsx'&&caches[index]?.get(address)===true;imported={value:verified?value as ImportPrimitive:null,formula:cell.f,unverified:!verified||value===null,...(formattedIdentifier?{formattedIdentifier}:{})};}
   rows[location.r][location.c]=imported;
  }
  // Preserve positions and literal blanks, never fill data-row merged cells with invented values.
  for(const row of rows)for(let column=0;column<row.length;column++)if(row[column]===undefined)row[column]=null;
  return {name,rows,dateSystem,hidden:!!workbook.Workbook?.Sheets?.[index]?.Hidden,merges:(sheet['!merges']||[]).map(merge=>({startRow:merge.s.r,endRow:merge.e.r,startColumn:merge.s.c,endColumn:merge.e.c}))};
 });
 if(!sheets.some(sheet=>sheet.rows.some(row=>row.some(cell=>cell!==null))))throw new Error('읽을 수 있는 표 데이터가 없습니다.');
 if(formulaCount)warnings.push('수식은 실행하지 않습니다. 저장된 결과만 검토하며 결과가 없는 수식 셀은 확인 필요로 표시합니다.');
 warnings.push('실제 홈택스 반기·은행 다운로드 원본 양식 전체가 검증된 것은 아닙니다. 인식한 제목과 행별 금액을 확인한 뒤 저장해주세요.');
 return {fileName:file.name,format,sheets,warnings};
}
