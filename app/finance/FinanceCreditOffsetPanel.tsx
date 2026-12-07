"use client";
import {useMemo,useRef,useState} from 'react';
import {assertValidFinanceData,creditOffsetSuggestions,invoiceBalance,type FinanceData,type FinanceCreditOffset,type FinanceInvoice} from './model';
import {MoneyField,formatWon,newFinanceId} from './FinanceForms';

const partyKey=(value:string)=>value.normalize('NFKC').replace(/\s/g,'').toLowerCase();
const describe=(invoice:FinanceInvoice|undefined)=>invoice?`${invoice.issueDate} · ${invoice.counterparty} · ${invoice.itemName} · ${formatWon(invoice.totalAmount)}`:'계산서 확인 필요';
const message=(cause:unknown)=>cause instanceof Error?cause.message:'상계 내용을 확인해주세요.';

/** Local editing of invoice-to-credit offsets. Bank settlements/refunds are a separate workflow. */
export default function FinanceCreditOffsetPanel({data,creditInvoiceId,onApply,onClose}:{data:FinanceData;creditInvoiceId?:string;onApply:(next:FinanceData)=>void;onClose:()=>void}){
 const initial=useRef(JSON.stringify(data.creditOffsets||[]));
 const [offsets,setOffsets]=useState<FinanceCreditOffset[]>(()=>(data.creditOffsets||[]).map(row=>({...row}))),[creditId,setCreditId]=useState(creditInvoiceId||''),[invoiceId,setInvoiceId]=useState(''),[amount,setAmount]=useState(0),[error,setError]=useState('');
 const draft=useMemo<FinanceData>(()=>({...data,creditOffsets:offsets}),[data,offsets]);
 const verification=useMemo(()=>{try{assertValidFinanceData(draft);return {suggestions:creditOffsetSuggestions(draft),error:''};}catch(cause){return {suggestions:[],error:message(cause)};}},[draft]);
 const credits=data.invoices.filter(invoice=>invoice.kind==='credit'&&invoice.totalAmount<0&&invoice.status==='issued');
 const credit=data.invoices.find(invoice=>invoice.id===creditId),invoice=data.invoices.find(item=>item.id===invoiceId);
 const originals=data.invoices.filter(item=>item.kind==='invoice'&&item.totalAmount>0&&item.status==='issued'&&(!credit||item.direction===credit.direction&&partyKey(item.counterparty)===partyKey(credit.counterparty)));
 let creditBalance:ReturnType<typeof invoiceBalance>|null=null,originalBalance:ReturnType<typeof invoiceBalance>|null=null,balanceError='';
 try{if(credit)creditBalance=invoiceBalance(draft,credit.id);if(invoice)originalBalance=invoiceBalance(draft,invoice.id);}catch(cause){balanceError=message(cause);}
 const creditAvailable=Math.abs(creditBalance?.outstandingAmount||0),originalAvailable=Math.max(0,originalBalance?.outstandingAmount||0),maximum=Math.min(creditAvailable,originalAvailable);
 const dirty=JSON.stringify(offsets)!==initial.current;
 const suggestions=verification.suggestions.filter(item=>!creditId||item.creditInvoiceId===creditId);
 const stale=JSON.stringify(data.creditOffsets||[])!==initial.current;
 function add(){
  setError('');try{
   if(stale)throw new Error('상계 목록이 다른 작업에서 변경되었습니다. 닫고 최신 자료로 다시 열어주세요.');
   if(!creditId||!invoiceId)throw new Error('감액 계산서와 원계산서를 각각 선택해주세요.');
   if(offsets.some(row=>row.creditInvoiceId===creditId&&row.invoiceId===invoiceId))throw new Error('두 계산서 사이에 상계가 이미 있습니다. 기존 상계를 해제한 뒤 원하는 전체 금액으로 다시 작성해주세요.');
   const next=[...offsets,{id:newFinanceId(),invoiceId,creditInvoiceId:creditId,amount}];
   assertValidFinanceData({...data,creditOffsets:next});setOffsets(next);setAmount(0);
  }catch(cause){setError(message(cause));}
 }
 function remove(id:string){
  setError('');try{const next=offsets.filter(row=>row.id!==id);assertValidFinanceData({...data,creditOffsets:next});setOffsets(next);}catch(cause){setError(message(cause));}
 }
 function apply(){
  setError('');try{
   if(stale)throw new Error('상계 목록이 다른 작업에서 변경되었습니다. 닫고 최신 자료로 다시 열어주세요.');
   const next:FinanceData={...data,creditOffsets:offsets.map(row=>({...row}))};assertValidFinanceData(next);onApply(next);onClose();
  }catch(cause){setError(message(cause));}
 }
 return <div className="finance-credit-offset">
  <p className="finance-hint">아직 입금·지급하지 않은 원계산서 잔액을 감액 계산서로 줄이는 기능입니다. 이미 받은 돈을 돌려주거나 돌려받는 경우에는 입출금에서 실제 환급 거래를 연결해주세요. 상계는 은행 거래를 생성하지 않습니다.</p>
  {stale&&<p role="alert" className="finance-error">상계 목록이 변경되었습니다. 다른 작업을 덮어쓰지 않도록 닫고 다시 열어주세요.</p>}
  {verification.error&&<p role="alert" className="finance-error">{verification.error}</p>}
  {suggestions.length>0&&<section className="finance-credit-suggestions"><h3>당초 승인번호가 일치하는 후보</h3><p className="finance-hint">후보를 선택해도 바로 상계하지 않습니다. 원계산서와 금액을 확인한 뒤 추가해주세요.</p><ul>{suggestions.map(candidate=>{
   const source=data.invoices.find(item=>item.id===candidate.invoiceId),reduction=data.invoices.find(item=>item.id===candidate.creditInvoiceId);
   return <li key={`${candidate.creditInvoiceId}:${candidate.invoiceId}`}><div><strong>{describe(reduction)}</strong><small>원계산서: {describe(source)}</small><small>{candidate.reasons.join(' · ')} · 가능한 상계 {formatWon(candidate.amount)}</small></div><button type="button" className="ghost" onClick={()=>{setCreditId(candidate.creditInvoiceId);setInvoiceId(candidate.invoiceId);setAmount(candidate.amount);setError('');}}>이 후보 선택</button></li>;
  })}</ul></section>}
  <div className="finance-form-grid">
   <label className="finance-wide">감액 계산서<select value={creditId} onChange={event=>{setCreditId(event.target.value);setInvoiceId('');setAmount(0);setError('');}}><option value="">선택해주세요</option>{credits.map(item=><option key={item.id} value={item.id}>{describe(item)}</option>)}</select></label>
   <label className="finance-wide">상계할 원계산서<select value={invoiceId} onChange={event=>{setInvoiceId(event.target.value);setAmount(0);setError('');}}><option value="">선택해주세요</option>{originals.map(item=><option key={item.id} value={item.id}>{describe(item)}</option>)}</select><small>같은 매출·매입 구분과 거래처의 일반 계산서만 표시합니다.</small></label>
  </div>
  {!credits.length&&<p className="finance-hint">상계할 수 있는 음수 감액 계산서가 없습니다. 원본 금액과 종류를 확인해주세요.</p>}
  {creditId&&originals.length===0&&<p className="finance-hint">동일 거래처·구분의 일반 계산서가 없습니다. 계산서 정보와 당초 승인번호를 확인해주세요.</p>}
  <div className="finance-credit-balances">
   <article><h3>원계산서</h3><dl><div><dt>계산서 금액</dt><dd>{invoice?formatWon(invoice.totalAmount):'선택 필요'}</dd></div><div><dt>은행 입출금 연결</dt><dd>{originalBalance?formatWon(originalBalance.cashAllocatedAmount):'—'}</dd></div><div><dt>감액 상계</dt><dd>{originalBalance?formatWon(originalBalance.creditOffsetAmount):'—'}</dd></div><div><dt>남은 미수·미지급</dt><dd><strong>{originalBalance?formatWon(originalAvailable):'—'}</strong></dd></div></dl></article>
   <article><h3>감액 계산서</h3><dl><div><dt>감액 금액</dt><dd>{credit?formatWon(Math.abs(credit.totalAmount)):'선택 필요'}</dd></div><div><dt>실제 환급 연결</dt><dd>{creditBalance?formatWon(creditBalance.cashAllocatedAmount):'—'}</dd></div><div><dt>원계산서 상계</dt><dd>{creditBalance?formatWon(creditBalance.creditOffsetAmount):'—'}</dd></div><div><dt>남은 감액 처리액</dt><dd><strong>{creditBalance?formatWon(creditAvailable):'—'}</strong></dd></div></dl></article>
  </div>
  {balanceError&&<p role="alert" className="finance-error">{balanceError}</p>}
  <div className="finance-form-grid"><MoneyField label="이번에 상계할 금액" value={amount} onChange={value=>{setAmount(value);setError('');}}/><div className="finance-credit-add"><span>양쪽 잔액 기준 한도: {formatWon(maximum)}</span><div><button type="button" className="ghost" disabled={!credit||!invoice||maximum<=0||stale} onClick={()=>{setAmount(maximum);setError('');}}>상계 가능 잔액 입력</button><button type="button" className="primary" disabled={!credit||!invoice||stale||!!verification.error||!!balanceError} onClick={add}>상계 추가</button></div></div></div>
  <section className="finance-credit-existing"><h3>작성 중인 상계 목록</h3><p className="finance-hint">추가·해제는 이 창에서만 변경됩니다. 작성 내용에 반영한 뒤 상단 저장 버튼으로 저장하며, 취소하면 기존 상계를 유지합니다.</p><div className="finance-table-wrap"><table className="finance-table finance-small-table"><thead><tr><th>감액 계산서</th><th>원계산서</th><th className="numeric">상계금액</th><th>해제</th></tr></thead><tbody>{offsets.map(row=><tr key={row.id}><td>{describe(data.invoices.find(item=>item.id===row.creditInvoiceId))}</td><td>{describe(data.invoices.find(item=>item.id===row.invoiceId))}</td><td className="numeric">{formatWon(row.amount)}</td><td><button type="button" className="ghost" disabled={stale} onClick={()=>remove(row.id)}>상계 해제</button></td></tr>)}{!offsets.length&&<tr><td colSpan={4} className="finance-empty">등록된 상계가 없습니다.</td></tr>}</tbody></table></div></section>
  {error&&<p role="alert" className="finance-error">{error}</p>}
  <div className="finance-dialog-actions"><button type="button" className="ghost" onClick={onClose}>취소</button><button type="button" className="primary" disabled={!dirty||stale||!!verification.error} onClick={apply}>상계 변경 작성 내용에 반영</button></div>
 </div>;
}
