"use client";
import {useEffect,useMemo,useRef,useState,type ChangeEvent} from 'react';
import {formatWon,newFinanceId} from './FinanceForms';
import {validateFinanceData,type FinanceData,type FinanceInvoice,type FinanceBankTransaction} from './model';
import {readFinanceWorkbook,type FinanceWorkbookResult} from './workbook-reader';
import {parseInvoiceSheet,parseBankSheet,INVOICE_COLUMN_LABELS,BANK_COLUMN_LABELS,type ImportSheet,type ImportCell,type InvoiceColumns,type BankColumns,type ImportParseResult,type ParsedImportRow,type ParsedInvoice,type ParsedBankTransaction} from './import';

type ImportKind='unknown'|'sale'|'purchase'|'bank';
type ImportRecord=ParsedInvoice|ParsedBankTransaction;
type Preview=ImportParseResult<ImportRecord,InvoiceColumns|BankColumns>;
type Job={id:string;fileId:string;fileName:string;fileSize:number;format:FinanceWorkbookResult['format'];sheet:ImportSheet;fileWarnings:string[];kind:ImportKind;candidate:ImportKind;accountId:string;headerRow?:number;mapping:Record<string,number>;signedAmount:boolean;selected:number[];reviewed:boolean;page:number;parsed:Preview|null};
const MAX_TOTAL_BYTES=50*1024*1024,MAX_TOTAL_ROWS=50000,PAGE_SIZE=50;
const kindLabel:Record<ImportKind,string>={unknown:'유형 선택',sale:'매출 세금계산서',purchase:'매입 세금계산서',bank:'은행 거래내역'};
const cellText=(cell:ImportCell|undefined)=>{if(cell!==null&&typeof cell==='object'&&cell.formattedIdentifier!==undefined)return cell.formattedIdentifier;const value=cell!==null&&typeof cell==='object'?cell.value:cell;return value===null||value===undefined?'':String(value);};
const normalizedApproval=(value:string|undefined)=>(value||'').normalize('NFKC').replace(/[\s-]/g,'').toUpperCase();
const isBank=(record:ImportRecord):record is ParsedBankTransaction=>'bankAccountId' in record;

function interpret(job:Job,data:FinanceData):Preview|null{
 if(job.kind==='unknown')return null;
 if(job.kind==='bank'){
  const account=data.bankAccounts.find(item=>item.id===job.accountId);
  return parseBankSheet(job.sheet,{accountId:job.accountId,accountNumber:account?.accountNumber,headerRow:job.headerRow,mapping:job.mapping as Partial<BankColumns>,signedAmount:job.signedAmount}) as Preview;
 }
 return parseInvoiceSheet(job.sheet,{direction:job.kind,headerRow:job.headerRow,mapping:job.mapping as Partial<InvoiceColumns>}) as Preview;
}
function candidateFor(sheet:ImportSheet):ImportKind{
 const bank=parseBankSheet(sheet,{accountId:'candidate-only'}),invoice=parseInvoiceSheet(sheet,{direction:'sale'});
 const bankFound=bank.headerRow!==null&&!bank.needsMapping,invoiceFound=invoice.headerRow!==null&&!invoice.needsMapping;
 if(bankFound&&!invoiceFound)return 'bank';
 if(invoiceFound&&!bankFound){
  const labels=sheet.rows.slice(0,invoice.headerRow||1).flat().map(cellText).join(' '),sale=/매출/.test(labels),purchase=/매입/.test(labels);
  if(sale!==purchase)return sale?'sale':'purchase';
 }
 return 'unknown';
}
function existingProblem(record:ImportRecord,data:FinanceData):string|null{
 if(isBank(record)){
  const existing=data.bankTransactions.find(item=>item.source?.fingerprint===record.sourceFingerprint||!!record.bankReference&&item.bankAccountId===record.bankAccountId&&item.bankReference===record.bankReference);
  if(existing)return existing.date===record.date&&existing.amount===record.amount&&existing.bankAccountId===record.bankAccountId&&existing.counterparty===record.counterparty
   ?`이미 등록된 거래입니다. ${existing.date} ${formatWon(existing.amount)}. 다시 추가하지 않습니다.`
   :`기존 거래와 식별값이 같지만 내용이 다릅니다. 기존 ${existing.date} ${formatWon(existing.amount)} / 원본 ${record.date} ${formatWon(record.amount)}. 덮어쓰지 않으며 기존 거래에서 비교·수정해주세요.`;
 }else{
  const existing=data.invoices.find(item=>item.source?.fingerprint===record.sourceFingerprint||!!record.approvalNumber&&normalizedApproval(item.approvalNumber)===normalizedApproval(record.approvalNumber));
  if(existing)return existing.issueDate===record.issueDate&&existing.totalAmount===record.totalAmount&&existing.supplyAmount===record.supplyAmount&&existing.vatAmount===record.vatAmount&&existing.direction===record.direction&&existing.status===record.status&&existing.counterparty===record.counterparty&&existing.itemName===(record.itemName||'원본 품목 미기재')&&normalizedApproval(existing.originalApprovalNumber)===normalizedApproval(record.originalApprovalNumber)
   ?`이미 등록된 계산서입니다. ${existing.issueDate} ${formatWon(existing.totalAmount)}. 다시 추가하지 않습니다.`
   :`기존 계산서와 식별값이 같지만 내용이 다릅니다. 기존 ${existing.issueDate} ${existing.counterparty} 공급가 ${formatWon(existing.supplyAmount)}·세액 ${formatWon(existing.vatAmount)}·합계 ${formatWon(existing.totalAmount)}·${existing.status} / 원본 ${record.issueDate} ${record.counterparty} 공급가 ${formatWon(record.supplyAmount)}·세액 ${formatWon(record.vatAmount)}·합계 ${formatWon(record.totalAmount)}·${record.status}. 덮어쓰지 않으며 기존 계산서에서 비교·수정해주세요.`;
 }
 return null;
}
function possibleExisting(record:ImportRecord,data:FinanceData):string|null{
 if(isBank(record))return data.bankTransactions.some(item=>item.bankAccountId===record.bankAccountId&&item.date===record.date&&item.amount===record.amount&&item.counterparty===record.counterparty)
  ?'같은 날·계좌·상대방·금액인 기존 거래가 있습니다. 별도 거래인지 확인해주세요.':null;
 return data.invoices.some(item=>item.direction===record.direction&&item.issueDate===record.issueDate&&item.counterparty===record.counterparty&&item.totalAmount===record.totalAmount)
  ?'같은 날·거래처·금액인 기존 계산서가 있습니다. 별도 발급 건인지 확인해주세요.':null;
}
function sourceFor(job:Job,row:ParsedImportRow<ImportRecord>,batchId:string){return {fingerprint:row.record!.sourceFingerprint,fileName:`${job.fileName} · ${job.sheet.name}`,rowNumber:row.rowNumber,importBatchId:batchId};}

export default function FinanceImportPanel({data,onApply,onClose}:{data:FinanceData;onApply:(next:FinanceData)=>void;onClose:()=>void}){
 const [jobs,setJobs]=useState<Job[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[fileErrors,setFileErrors]=useState<string[]>([]);
 const alive=useRef(true),fileInput=useRef<HTMLInputElement|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const selectedCount=jobs.reduce((sum,job)=>sum+job.selected.length,0),loadedFiles=new Map(jobs.map(job=>[job.fileId,job.fileSize]));
 const fingerprints=useMemo(()=>{const counts=new Map<string,number>();for(const job of jobs)for(const row of job.parsed?.rows||[])if(row.record)counts.set(row.record.sourceFingerprint,(counts.get(row.record.sourceFingerprint)||0)+1);return counts;},[jobs]);
 function update(id:string,change:Partial<Job>,reparse=false){
  setError('');setJobs(previous=>previous.map(job=>{if(job.id!==id)return job;const next={...job,...change,reviewed:change.reviewed??false};if(reparse){next.selected=[];next.page=0;next.reviewed=false;next.parsed=interpret(next,data);}return next;}));
 }
 async function filesSelected(event:ChangeEvent<HTMLInputElement>){
  const files=Array.from(event.target.files||[]);event.target.value='';if(!files.length)return;
  if(files.reduce((sum,file)=>sum+file.size,0)+[...loadedFiles.values()].reduce((sum,size)=>sum+size,0)>MAX_TOTAL_BYTES){setError('한 번에 선택한 전체 파일은 50MB 이하만 읽을 수 있습니다. 나누어 가져와주세요.');return;}
  setBusy(true);setError('');setFileErrors([]);const added:Job[]=[],failures:string[]=[];let totalRows=jobs.reduce((sum,job)=>sum+job.sheet.rows.length,0);
  for(const file of files){
   try{
    const workbook=await readFinanceWorkbook(file);if(!alive.current)return;
    const count=workbook.sheets.reduce((sum,sheet)=>sum+sheet.rows.length,0);if(totalRows+count>MAX_TOTAL_ROWS)throw new Error('한 번에 읽는 전체 시트는 합계 50,000행 이하로 나누어주세요.');totalRows+=count;
    const fileId=newFinanceId();
    for(const sheet of workbook.sheets){
     const candidate=candidateFor(sheet),job:Job={id:newFinanceId(),fileId,fileName:file.name,fileSize:file.size,format:workbook.format,sheet,fileWarnings:workbook.warnings,kind:candidate,candidate,accountId:'',mapping:{},signedAmount:false,selected:[],reviewed:false,page:0,parsed:null};
     job.parsed=interpret(job,data);added.push(job);
    }
   }catch(cause){failures.push(`${file.name}: ${cause instanceof Error?cause.message:'파일을 읽지 못했습니다.'}`);}
  }
  if(alive.current){setJobs(previous=>[...previous,...added]);setFileErrors(failures);setBusy(false);}
 }
 function apply(){
  setError('');try{
   if(!selectedCount)throw new Error('반영할 행을 선택해주세요.');
   if(jobs.some(job=>job.selected.length&&!job.reviewed))throw new Error('선택한 행이 있는 각 시트의 검토 완료를 체크해주세요.');
   const next:FinanceData={...data,invoices:[...data.invoices],bankTransactions:[...data.bankTransactions]},batchId=newFinanceId(),seen=new Set<string>();
   for(const job of jobs){
    if(!job.selected.length)continue;
    const fresh=interpret(job,data);if(!fresh||fresh.errors.length||fresh.needsMapping)throw new Error(`${job.fileName} · ${job.sheet.name}: 유형·계좌·제목 행·열을 확인해주세요.`);
    for(const number of job.selected){
     const row=fresh.rows.find(item=>item.rowNumber===number);if(!row?.record||row.errors.length)throw new Error(`${number}행에 오류가 있습니다. 원본 또는 열 매핑을 확인해주세요.`);
     const record=row.record,existing=existingProblem(record,data);if(existing)throw new Error(`${number}행: ${existing}`);
     if(seen.has(record.sourceFingerprint))throw new Error('선택한 행에 같은 식별값이 여러 개 있습니다. 같은 거래는 한 행만 선택해주세요.');seen.add(record.sourceFingerprint);
     const source=sourceFor(job,row,batchId);
     if(isBank(record)){
      const account=data.bankAccounts.find(item=>item.id===record.bankAccountId);if(!account?.active)throw new Error('선택한 회사 계좌가 더 이상 사용 중이 아닙니다.');
      const transaction:FinanceBankTransaction={id:newFinanceId(),bankAccountId:record.bankAccountId,date:record.date,amount:record.amount,counterparty:record.counterparty,memo:[record.memo,`원본 거래일시: ${record.occurredAt}`,...(record.balance===undefined?[]:[`원본 거래후 잔액: ${record.balance}원`])].filter(Boolean).join('\n'),...(record.bankReference?{bankReference:record.bankReference}:{}),source};next.bankTransactions.push(transaction);
     }else{
      const invoice:FinanceInvoice={id:newFinanceId(),direction:record.direction,issueDate:record.issueDate,counterparty:record.counterparty,itemName:record.itemName||'원본 품목 미기재',supplyAmount:record.supplyAmount,vatAmount:record.vatAmount,totalAmount:record.totalAmount,kind:record.kind,status:record.status,...(record.approvalNumber?{approvalNumber:record.approvalNumber}:{}),...(record.businessNumber?{businessNumber:record.businessNumber}:{}),...(record.originalApprovalNumber?{originalApprovalNumber:record.originalApprovalNumber}:{}),memo:[record.issuedDate?`원본 발급일자: ${record.issuedDate}`:'',record.sourceInvoiceType?`원본 계산서 종류: ${record.sourceInvoiceType}`:'',record.sourceStatus?`원본 상태: ${record.sourceStatus}`:'',record.originalApprovalNumber?`당초 승인번호: ${record.originalApprovalNumber} (미연결)`:''].filter(Boolean).join('\n')||undefined,source};
      // The original number is provenance, never an automatic link to another invoice.
      next.invoices.push(invoice);
     }
    }
   }
   const validation=validateFinanceData(next);if(!validation.valid)throw new Error(validation.issues.slice(0,8).map(issue=>`${issue.path}: ${issue.message}`).join('\n'));
   onApply(next);onClose();
  }catch(cause){setError(cause instanceof Error?cause.message:'반영할 행을 확인해주세요.');}
 }
 return <div className="finance-import">
  <p className="finance-hint">원본 Excel·CSV는 브라우저에서만 읽습니다. 선택한 거래값을 작성 내용에 반영한 뒤 상단 저장 버튼으로 저장합니다. 수식 실행·외부 주소 접속·거래 자동 연결은 하지 않습니다.</p>
  <p className="finance-hint">홈택스 반기별·신한은행 및 다른 은행의 실제 내려받기 양식 전체가 검증된 것은 아닙니다. 자동 인식은 후보이며 제목 행·열·각 행의 금액을 확인해주세요. 파일당 20MB, 전체 50MB·50,000행까지 읽습니다.</p>
  <div className="finance-import-toolbar"><input ref={fileInput} type="file" accept=".xlsx,.xls,.csv" multiple disabled={busy} aria-label="매출매입·은행 원본 파일 선택" onChange={event=>void filesSelected(event)}/><button type="button" className="ghost" disabled={busy||!jobs.length} onClick={()=>{setJobs([]);setError('');setFileErrors([]);}}>선택 파일 비우기</button><span>{busy?'원본 읽는 중…':`${loadedFiles.size}개 파일 · ${jobs.length}개 시트 · ${selectedCount}행 선택`}</span></div>
  {fileErrors.map((message,index)=><p key={index} role="alert" className="finance-error">{message}</p>)}
  {jobs.map(job=>{
   const parsed=job.parsed,rows=parsed?.rows||[],labels=job.kind==='bank'?BANK_COLUMN_LABELS:INVOICE_COLUMN_LABELS,actualColumns=parsed?.columns as Record<string,number|undefined>|undefined;
   const pageCount=Math.max(1,Math.ceil(rows.length/PAGE_SIZE)),page=Math.min(job.page,pageCount-1),visible=rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE),width=Math.max(0,...job.sheet.rows.map(row=>row.length));
   const available=rows.filter(row=>row.record&&!row.errors.length&&!existingProblem(row.record,data));
   const selectedTotal=rows.filter(row=>row.record&&job.selected.includes(row.rowNumber)).reduce((sum,row)=>sum+(isBank(row.record!)?row.record!.amount:(row.record as ParsedInvoice).totalAmount),0);
   return <section className="finance-import-job" key={job.id}>
    <header><div><h3>{job.fileName}</h3><p>{job.sheet.name} · {job.format.toUpperCase()}{job.sheet.hidden?' · 숨김 시트':''}</p></div><button type="button" className="ghost" disabled={busy} onClick={()=>setJobs(previous=>previous.filter(item=>item.id!==job.id))}>이 시트 제외</button></header>
    <div className="finance-import-settings"><label>자료 유형{job.candidate!=='unknown'&&<small>자동 후보: {kindLabel[job.candidate]}</small>}<select value={job.kind} onChange={event=>update(job.id,{kind:event.target.value as ImportKind,mapping:{},headerRow:undefined,signedAmount:false},true)}><option value="unknown">직접 선택해주세요</option><option value="sale">매출 세금계산서</option><option value="purchase">매입 세금계산서</option><option value="bank">은행 거래내역</option></select></label>
    {job.kind==='bank'&&<><label>등록할 회사 계좌<select value={job.accountId} onChange={event=>update(job.id,{accountId:event.target.value},true)}><option value="">계좌 선택 필수</option>{data.bankAccounts.filter(account=>account.active).map(account=><option key={account.id} value={account.id}>{account.name} · {account.bankName} · 끝 {account.accountNumber.slice(-4)}</option>)}</select></label><label className="finance-check"><input type="checkbox" checked={job.signedAmount} onChange={event=>update(job.id,{signedAmount:event.target.checked},true)}/>단일 금액에서 양수=입금·음수=출금인 원본임을 확인</label></>}
    <label>제목 행<input type="number" min="1" max={job.sheet.rows.length||1} value={job.headerRow??parsed?.headerRow??''} placeholder="자동 인식" onChange={event=>update(job.id,{headerRow:event.target.value?Number(event.target.value):undefined},true)}/></label></div>
    {job.kind==='unknown'&&<p className="finance-error">매출·매입·은행 중 하나를 선택해주세요. 파일명만으로 매출과 매입을 확정하지 않습니다.</p>}
    <details className="finance-import-mapping"><summary>인식한 열 확인·직접 지정</summary><div className="finance-import-mapping-grid">{Object.entries(labels).map(([field,label])=><label key={field}>{label}<select value={actualColumns?.[field]??''} onChange={event=>{const mapping={...job.mapping};if(event.target.value==='')delete mapping[field];else mapping[field]=Number(event.target.value);update(job.id,{mapping},true);}}><option value="">자동 인식 / 미지정</option>{Array.from({length:width},(_,column)=><option key={column} value={column}>{column+1}열 · {parsed?.headers[column]||cellText(job.sheet.rows[(job.headerRow??parsed?.headerRow??1)-1]?.[column])||'(제목 없음)'}</option>)}</select></label>)}</div><p className="finance-hint">자동 인식되지 않은 열을 지정할 수 있습니다. 원본 금액은 임의 계산·보정하지 않습니다.</p></details>
    {job.fileWarnings.map((message,index)=><p className="finance-hint" key={index}>{message}</p>)}
    {parsed?.errors.map((message,index)=><p className="finance-error" key={index}>{message}</p>)}
    {parsed&&<><div className="finance-import-selection"><button type="button" className="ghost" disabled={!available.length||busy} onClick={()=>update(job.id,{selected:available.map(row=>row.rowNumber)})}>오류·기등록 제외 전체 선택</button><button type="button" className="ghost" disabled={!job.selected.length} onClick={()=>update(job.id,{selected:[]})}>선택 해제</button><span>자료 {rows.length}행 · 선택 {job.selected.length}행 · {formatWon(selectedTotal)}</span></div>
    <div className="finance-import-table-wrap"><table className="finance-import-table"><thead><tr><th>선택</th><th>원본 행</th><th>날짜</th><th>거래처·내용</th><th>{job.kind==='bank'?'입금 / 출금':'공급가 / 세액 / 합계'}</th><th>확인 사항</th><th>원본</th></tr></thead><tbody>{visible.map(row=>{
     const record=row.record,existing=record?existingProblem(record,data):null,possible=record&&!existing?possibleExisting(record,data):null,duplicate=record&&(fingerprints.get(record.sourceFingerprint)||0)>1;
     return <tr key={row.rowNumber} className={row.errors.length||existing?'finance-import-invalid':''}><td><input type="checkbox" aria-label={`${job.fileName} ${job.sheet.name} ${row.rowNumber}행 선택`} disabled={!record||!!row.errors.length||!!existing||busy} checked={job.selected.includes(row.rowNumber)} onChange={event=>update(job.id,{selected:event.target.checked?[...job.selected,row.rowNumber]:job.selected.filter(number=>number!==row.rowNumber)})}/></td><td>{row.rowNumber}</td><td>{record?(isBank(record)?record.occurredAt:record.issueDate):'확인 필요'}</td><td>{record?(isBank(record)?<>{record.counterparty}<small>{record.memo}</small></>:<>{record.counterparty}<small>{record.itemName}</small></>):'원본 확인'}</td><td>{record?(isBank(record)?<><span>입금 {formatWon(record.deposit)}</span><span>출금 {formatWon(record.withdrawal)}</span></>:<><span>{formatWon(record.supplyAmount)}</span><span>세액 {formatWon(record.vatAmount)}</span><strong>{formatWon(record.totalAmount)}</strong></>):'확인 필요'}</td><td><ul>{row.errors.map((message,index)=><li className="finance-error" key={`error-${index}`}>{message}</li>)}{existing&&<li className="finance-error">{existing}</li>}{possible&&<li>{possible}</li>}{duplicate&&<li>다른 파일·시트에 같은 식별값이 있습니다. 같은 거래라면 한 행만 선택해주세요.</li>}{row.warnings.map((message,index)=><li key={`warning-${index}`}>{message}</li>)}</ul></td><td><details><summary>보기</summary><dl>{row.raw.map((cell,column)=><div key={column}><dt>{parsed.headers[column]||`${column+1}열`}</dt><dd>{cellText(cell)}{cell!==null&&typeof cell==='object'&&cell.formula&&<small>수식 저장값{cell.unverified?' · 결과 미확인':''}</small>}</dd></div>)}</dl></details></td></tr>;
    })}{!visible.length&&<tr><td colSpan={7}>유형·계좌·제목 행·열을 확인하면 검토할 행이 표시됩니다.</td></tr>}</tbody></table></div>
    <div className="finance-import-paging"><button type="button" className="ghost" disabled={page===0} onClick={()=>update(job.id,{page:page-1,reviewed:job.reviewed})}>이전 50행</button><span>{page+1} / {pageCount}</span><button type="button" className="ghost" disabled={page+1>=pageCount} onClick={()=>update(job.id,{page:page+1,reviewed:job.reviewed})}>다음 50행</button></div>
    <label className="finance-check finance-import-review"><input type="checkbox" checked={job.reviewed} disabled={!job.selected.length||!!parsed.errors.length} onChange={event=>update(job.id,{reviewed:event.target.checked})}/>자료 유형·회사 계좌·선택한 행의 날짜·금액·경고와 중복 후보를 원본과 대조했습니다.</label></>}
   </section>;
  })}
  {error&&<p role="alert" className="finance-error" style={{whiteSpace:'pre-line'}}>{error}</p>}
  <div className="finance-dialog-actions"><button type="button" className="ghost" disabled={busy} onClick={onClose}>취소</button><button type="button" className="primary" disabled={busy||!selectedCount} onClick={apply}>{selectedCount}행 작성 내용에 반영</button></div>
 </div>;
}
