import {assertValidFinanceData,evidenceChecklist,invoiceBalance,type FinanceAllocation,type FinanceAttachment,type FinanceBankAccount,type FinanceBankTransaction,type FinanceContract,type FinanceCreditOffset,type FinanceData,type FinanceDirection,type FinanceEntityType,type FinanceEvidenceChecklistItem,type FinanceInvoice,type FinanceInvoiceBalance} from './model.ts';

export type ContractDirectionFilter='all'|FinanceDirection;
export type ContractBankAllocationView={allocation:FinanceAllocation;transaction:FinanceBankTransaction;account:FinanceBankAccount;amount:number;flow:'incoming'|'outgoing'};
export type ContractCreditOffsetView={offset:FinanceCreditOffset;otherInvoice:FinanceInvoice;side:'original'|'credit'};
export type ContractInvoiceView={invoice:FinanceInvoice;balance:FinanceInvoiceBalance;bankAllocations:ContractBankAllocationView[];creditOffsets:ContractCreditOffsetView[];evidence:FinanceEvidenceChecklistItem[];activeAttachmentCount:number};
export type ContractEvidenceCard={documentType:string;required:boolean;attachments:FinanceAttachment[];present:boolean};
export type FinanceContractView={
 contract:FinanceContract;invoices:ContractInvoiceView[];invoiceCount:number;activeInvoiceCount:number;canceledInvoiceCount:number;
 issuedTotal:number;ordinaryIssuedTotal:number;creditIssuedTotal:number;
 /** Actual allocated cash only, not full source transaction amounts. */
 incomingCash:number;outgoingCash:number;cashSettledAmount:number;
 /** Never net a still-unpaid ordinary invoice against an unprocessed credit. */
 ordinaryOutstandingAmount:number;creditOutstandingAmount:number;netOutstandingAmount:number;
 /** Each offset counted once, even when both endpoint invoices belong to this contract. */
 creditOffsetAmount:number;evidence:FinanceEvidenceChecklistItem[];evidenceCards:ContractEvidenceCard[];requiredEvidenceCount:number;presentRequiredEvidenceCount:number;
};

function sum(values:number[],label:string):number{
 let total=0;for(const value of values){if(!Number.isSafeInteger(value)||!Number.isSafeInteger(total+value))throw new Error(`${label}: 안전한 원 단위 정수 합계 범위를 넘었습니다.`);total+=value;}return total;
}
function activeAttachments(data:FinanceData,type:FinanceEntityType,id:string){return data.attachments.filter(item=>item.entityType===type&&item.entityId===id&&item.status==='active'&&!item.deletedAt);}

/** Pure presentation model. No writes, guessed contract links, bank allocations, or invoice status changes. */
export function projectFinanceContracts(data:FinanceData):FinanceContractView[]{
 assertValidFinanceData(data);
 const transactions=new Map(data.bankTransactions.map(row=>[row.id,row])),accounts=new Map(data.bankAccounts.map(row=>[row.id,row])),invoices=new Map(data.invoices.map(row=>[row.id,row]));
 return data.contracts.map(contract=>{
  const invoiceViews:ContractInvoiceView[]=data.invoices.filter(invoice=>invoice.contractId===contract.id).map(invoice=>{
   const bankAllocations=data.allocations.filter(row=>row.invoiceId===invoice.id).map(allocation=>{
    const transaction=transactions.get(allocation.bankTransactionId);if(!transaction)throw new Error('계산서에 연결된 은행 거래를 찾을 수 없습니다.');
    const account=accounts.get(transaction.bankAccountId);if(!account)throw new Error('은행 거래의 회사 계좌를 찾을 수 없습니다.');
    return {allocation,transaction,account,amount:allocation.amount,flow:transaction.amount>0?'incoming' as const:'outgoing' as const};
   });
   const creditOffsets:ContractCreditOffsetView[]=(data.creditOffsets||[]).filter(row=>row.invoiceId===invoice.id||row.creditInvoiceId===invoice.id).map(offset=>{
    const side=offset.invoiceId===invoice.id?'original' as const:'credit' as const,otherInvoice=invoices.get(side==='original'?offset.creditInvoiceId:offset.invoiceId);
    if(!otherInvoice)throw new Error('감액 상계의 상대 계산서를 찾을 수 없습니다.');return {offset,otherInvoice,side};
   });
   return {invoice,balance:invoiceBalance(data,invoice.id),bankAllocations,creditOffsets,evidence:evidenceChecklist(data,'invoice',invoice.id),activeAttachmentCount:activeAttachments(data,'invoice',invoice.id).length};
  }).sort((a,b)=>b.invoice.issueDate.localeCompare(a.invoice.issueDate)||a.invoice.id.localeCompare(b.invoice.id));
  const active=invoiceViews.filter(row=>row.invoice.status==='issued'),bankRows=active.flatMap(row=>row.bankAllocations),invoiceIds=new Set(invoiceViews.map(row=>row.invoice.id));
  const incomingCash=sum(bankRows.filter(row=>row.flow==='incoming').map(row=>row.amount),'실입금 합계'),outgoingCash=sum(bankRows.filter(row=>row.flow==='outgoing').map(row=>row.amount),'실출금 합계');
  const issuedTotal=sum(active.map(row=>row.invoice.totalAmount),'발급 계산서 합계');
  const ordinaryOutstandingAmount=sum(active.map(row=>Math.max(0,row.balance.outstandingAmount)),'원계산서 미정산 합계'),creditOutstandingAmount=sum(active.map(row=>Math.abs(Math.min(0,row.balance.outstandingAmount))),'감액 계산서 미정산 합계');
  const evidence=evidenceChecklist(data,'contract',contract.id),required=new Set(contract.requiredDocuments),allEvidence=activeAttachments(data,'contract',contract.id);
  const evidenceCards=[...new Set(['contract','scope','report',...contract.requiredDocuments])].map(documentType=>{const attachments=allEvidence.filter(row=>row.documentType===documentType).sort((a,b)=>b.version-a.version);return {documentType,required:required.has(documentType),attachments,present:attachments.length>0};});
  return {contract,invoices:invoiceViews,invoiceCount:invoiceViews.length,activeInvoiceCount:active.length,canceledInvoiceCount:invoiceViews.length-active.length,issuedTotal,
   ordinaryIssuedTotal:sum(active.filter(row=>row.invoice.totalAmount>=0).map(row=>row.invoice.totalAmount),'일반 발급 합계'),creditIssuedTotal:sum(active.filter(row=>row.invoice.totalAmount<0).map(row=>row.invoice.totalAmount),'감액 발급 합계'),incomingCash,outgoingCash,
   cashSettledAmount:sum(contract.direction==='sale'?[incomingCash,-outgoingCash]:[outgoingCash,-incomingCash],'계약 순입출금 합계'),ordinaryOutstandingAmount,creditOutstandingAmount,netOutstandingAmount:sum([ordinaryOutstandingAmount,-creditOutstandingAmount],'계약 미정산 순액'),
   creditOffsetAmount:sum((data.creditOffsets||[]).filter(row=>invoiceIds.has(row.invoiceId)||invoiceIds.has(row.creditInvoiceId)).map(row=>row.amount),'계약 감액 상계 합계'),
   evidence,evidenceCards,requiredEvidenceCount:evidence.length,presentRequiredEvidenceCount:evidence.filter(row=>row.present).length};
 });
}

const searchKey=(value:string)=>value.normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/\s+/g,' ').trim();
export function filterFinanceContracts(views:FinanceContractView[],search='',direction:ContractDirectionFilter='all'):FinanceContractView[]{
 const terms=searchKey(search).split(' ').filter(Boolean);
 return views.filter(view=>{
  if(direction!=='all'&&view.contract.direction!==direction)return false;
  const text=searchKey([view.contract.name,view.contract.counterparty,view.contract.memo||'',view.contract.startDate,view.contract.endDate||'',...view.invoices.flatMap(row=>[row.invoice.itemName,row.invoice.counterparty,row.invoice.approvalNumber||''])].join(' '));
  return terms.every(term=>text.includes(term));
 }).sort((a,b)=>b.contract.startDate.localeCompare(a.contract.startDate)||a.contract.name.localeCompare(b.contract.name,'ko-KR')||a.contract.id.localeCompare(b.contract.id));
}

/** Includes retained canceled records; caller labels/filters them rather than inventing a contract. */
export function unassignedFinanceInvoices(data:FinanceData):FinanceInvoice[]{return data.invoices.filter(invoice=>!invoice.contractId);}
