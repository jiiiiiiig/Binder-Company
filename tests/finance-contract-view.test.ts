import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyFinanceData,type FinanceAttachment,type FinanceContract,type FinanceData,type FinanceInvoice} from '../app/finance/model.ts';
import {filterFinanceContracts,projectFinanceContracts,unassignedFinanceInvoices} from '../app/finance/contract-view.ts';

// Synthetic domain records. These tests do not create or modify production financial records.
const contract=(id:string,extra:Partial<FinanceContract>={}):FinanceContract=>({id,name:`계약 ${id}`,direction:'sale',counterparty:'거래처',startDate:'2026-01-01',endDate:'2026-12-31',totalAmount:1100,requiredDocuments:['contract','scope'],status:'active',...extra});
const invoice=(id:string,total=1100,extra:Partial<FinanceInvoice>={}):FinanceInvoice=>({id,direction:'sale',contractId:'A',counterparty:'거래처',itemName:`품목 ${id}`,issueDate:'2026-01-10',supplyAmount:total,vatAmount:0,totalAmount:total,kind:total<0?'credit':'invoice',status:'issued',...extra});
const base=():FinanceData=>({...emptyFinanceData(),contracts:[contract('A')],bankAccounts:[{id:'bank',name:'회사 주거래',bankName:'은행',accountNumber:'0012345',active:true}]});
const attachment=(id:string,extra:Partial<FinanceAttachment>={}):FinanceAttachment=>({id,entityType:'contract',entityId:'A',documentType:'contract',path:`contracts/A/${id}.pdf`,fileName:`${id}.pdf`,mimeType:'application/pdf',size:100,checksum:'a'.repeat(64),version:1,status:'active',createdAt:'2026-01-01T00:00:00Z',...extra});

test('계약마다 명시적으로 연결된 계산서만 묶고 같은 이름의 미연결 계산서는 남긴다',()=>{
 const data=base();data.invoices=[invoice('linked'),invoice('unassigned',550,{contractId:undefined}),invoice('unassigned-cancel',110,{contractId:undefined,status:'canceled'})];
 const before=structuredClone(data),views=projectFinanceContracts(data);
 assert.equal(views.length,1);assert.equal(views[0].invoices.length,1);assert.equal(views[0].issuedTotal,1100);
 assert.deepEqual(unassignedFinanceInvoices(data).map(row=>row.id),['unassigned','unassigned-cancel']);assert.deepEqual(data,before,'projection은 원본을 바꾸지 않는다');
});

test('하나의 은행 거래를 여러 계약·계산서에 분할한 경우 배분액만 표시·합산한다',()=>{
 const data=base();data.contracts.push(contract('B',{totalAmount:550}));data.invoices=[invoice('one',1100),invoice('two',550,{contractId:'B'})];
 data.bankTransactions=[{id:'tx',bankAccountId:'bank',date:'2026-01-20',amount:1650,counterparty:'거래처'}];
 data.allocations=[{id:'a',invoiceId:'one',bankTransactionId:'tx',amount:1100},{id:'b',invoiceId:'two',bankTransactionId:'tx',amount:550}];
 const views=projectFinanceContracts(data),a=views.find(row=>row.contract.id==='A')!,b=views.find(row=>row.contract.id==='B')!;
 assert.equal(a.cashSettledAmount,1100);assert.equal(b.cashSettledAmount,550);assert.equal(a.cashSettledAmount+b.cashSettledAmount,1650);
 assert.equal(a.invoices[0].bankAllocations[0].amount,1100);assert.equal(b.invoices[0].bankAllocations[0].amount,550);
 assert.equal(a.invoices[0].bankAllocations[0].transaction.amount,1650,'원거래를 참고로 남겨도 표시용 배분액과 구분한다');
 assert.equal(a.ordinaryOutstandingAmount,0);assert.equal(b.ordinaryOutstandingAmount,0);
});

test('부분 입금과 감액 상계는 은행 실액과 분리하며 같은 상계를 두 번 세지 않는다',()=>{
 const data=base();data.invoices=[invoice('original',1100),invoice('credit',-220)];
 data.bankTransactions=[{id:'paid',bankAccountId:'bank',date:'2026-01-20',amount:880,counterparty:'거래처'}];
 data.allocations=[{id:'cash',invoiceId:'original',bankTransactionId:'paid',amount:880}];
 data.creditOffsets=[{id:'offset',invoiceId:'original',creditInvoiceId:'credit',amount:220}];
 const view=projectFinanceContracts(data)[0];
 assert.equal(view.issuedTotal,880);assert.equal(view.ordinaryIssuedTotal,1100);assert.equal(view.creditIssuedTotal,-220);
 assert.equal(view.cashSettledAmount,880);assert.equal(view.incomingCash,880);assert.equal(view.outgoingCash,0);
 assert.equal(view.creditOffsetAmount,220,'원계산서·감액 계산서에 각각 있어도 offset ID 한 번');
 assert.equal(view.ordinaryOutstandingAmount,0);assert.equal(view.creditOutstandingAmount,0);
 for(const row of view.invoices){assert.equal(row.balance.creditOffsetAmount,220);assert.equal(row.creditOffsets.length,1);}
 assert.equal(view.invoices.find(row=>row.invoice.id==='credit')!.bankAllocations.length,0,'상계로 가짜 은행 거래를 만들지 않는다');
});

test('이미 받은 금액을 실제 환급한 경우 실입금 순액에서 환급 배분액만 차감한다',()=>{
 const data=base();data.invoices=[invoice('original',1100),invoice('credit',-220)];
 data.bankTransactions=[{id:'paid',bankAccountId:'bank',date:'2026-01-20',amount:1100,counterparty:'거래처'},{id:'refund',bankAccountId:'bank',date:'2026-02-01',amount:-220,counterparty:'거래처'}];
 data.allocations=[{id:'one',invoiceId:'original',bankTransactionId:'paid',amount:1100},{id:'two',invoiceId:'credit',bankTransactionId:'refund',amount:220}];
 const view=projectFinanceContracts(data)[0];assert.equal(view.incomingCash,1100);assert.equal(view.outgoingCash,220);assert.equal(view.cashSettledAmount,880);
 assert.equal(view.creditOffsetAmount,0);assert.equal(view.creditOutstandingAmount,0);assert.equal(view.invoices.find(row=>row.invoice.id==='credit')!.bankAllocations[0].flow,'outgoing');
});

test('매입의 실제 환급은 입금이고 지급 순액은 출금에서 환급을 차감한다',()=>{
 const data=base();data.contracts=[contract('A',{direction:'purchase'})];data.invoices=[invoice('original',1100,{direction:'purchase'}),invoice('credit',-220,{direction:'purchase'})];
 data.bankTransactions=[{id:'paid',bankAccountId:'bank',date:'2026-01-20',amount:-1100,counterparty:'거래처'},{id:'refund',bankAccountId:'bank',date:'2026-02-01',amount:220,counterparty:'거래처'}];
 data.allocations=[{id:'one',invoiceId:'original',bankTransactionId:'paid',amount:1100},{id:'two',invoiceId:'credit',bankTransactionId:'refund',amount:220}];
 const view=projectFinanceContracts(data)[0];assert.equal(view.outgoingCash,1100);assert.equal(view.incomingCash,220);assert.equal(view.cashSettledAmount,880);
});

test('미처리 감액을 미수와 임의 상계하지 않고 양쪽 미정산을 각각 노출한다',()=>{
 const data=base();data.invoices=[invoice('original',1100),invoice('credit',-220)];
 const view=projectFinanceContracts(data)[0];assert.equal(view.ordinaryOutstandingAmount,1100);assert.equal(view.creditOutstandingAmount,220);assert.equal(view.netOutstandingAmount,880);assert.equal(view.cashSettledAmount,0);assert.equal(view.creditOffsetAmount,0);
 assert.equal(view.invoices.find(row=>row.invoice.id==='credit')!.balance.outstandingAmount,-220);
});

test('다른 계약의 계산서와 명시적으로 상계한 경우 상대 계약을 보존한다',()=>{
 const data=base();data.contracts.push(contract('B'));data.invoices=[invoice('original',1100),invoice('credit',-220,{contractId:'B'})];data.creditOffsets=[{id:'offset',invoiceId:'original',creditInvoiceId:'credit',amount:220}];
 const views=projectFinanceContracts(data),a=views.find(row=>row.contract.id==='A')!,b=views.find(row=>row.contract.id==='B')!;
 assert.equal(a.invoices.length,1);assert.equal(b.invoices.length,1);assert.equal(a.invoices[0].creditOffsets[0].otherInvoice.contractId,'B');
 assert.equal(a.ordinaryOutstandingAmount,880);assert.equal(b.creditOutstandingAmount,0);assert.equal(a.cashSettledAmount,0);assert.equal(b.cashSettledAmount,0);
});

test('취소 계산서는 기록에 남지만 계산서 합계·미정산·현금에서 제외한다',()=>{
 const data=base();data.invoices=[invoice('current',550),invoice('canceled',1100,{status:'canceled'})];
 const view=projectFinanceContracts(data)[0];assert.equal(view.invoiceCount,2);assert.equal(view.activeInvoiceCount,1);assert.equal(view.canceledInvoiceCount,1);assert.equal(view.issuedTotal,550);assert.equal(view.ordinaryOutstandingAmount,550);assert.equal(view.cashSettledAmount,0);
});

test('계약 필수 증빙과 계산서 증빙은 독립이며 선택 항목을 미비로 세지 않는다',()=>{
 const data=base();data.invoices=[invoice('one',1100)];
 data.attachments=[attachment('active'),attachment('trashed',{documentType:'scope',status:'trashed',deletedAt:'2026-01-02T00:00:00Z'}),attachment('pending',{documentType:'scope',status:'pending'}),attachment('invoice',{entityType:'invoice',entityId:'one',documentType:'invoice'})];
 const view=projectFinanceContracts(data)[0];assert.equal(view.requiredEvidenceCount,2);assert.equal(view.presentRequiredEvidenceCount,1);
 const report=view.evidenceCards.find(row=>row.documentType==='report')!;assert.equal(report.required,false);assert.equal(report.present,false);
 assert.equal(view.evidenceCards.find(row=>row.documentType==='scope')!.present,false);assert.equal(view.invoices[0].evidence.length,0);assert.equal(view.invoices[0].activeAttachmentCount,1);
});

test('필수 증빙이 없는 계약도 계약서·과업·보고 카드를 선택 항목으로 표시한다',()=>{
 const data=base();data.contracts[0].requiredDocuments=[];
 const view=projectFinanceContracts(data)[0];assert.equal(view.requiredEvidenceCount,0);assert.equal(view.presentRequiredEvidenceCount,0);assert.deepEqual(view.evidenceCards.map(row=>[row.documentType,row.required]),[['contract',false],['scope',false],['report',false]]);
});

test('목록 필터·검색은 순수하며 연결 계산서의 품목·승인번호도 찾는다',()=>{
 const data=base();data.contracts=[contract('A',{name:'개발 용역',counterparty:'고객 A'}),contract('B',{name:'재료 매입',direction:'purchase'})];data.invoices=[invoice('one',1100,{itemName:'프로젝트 상세설계',approvalNumber:'ABC-2026'})];
 const views=projectFinanceContracts(data),before=structuredClone(views);
 assert.equal(filterFinanceContracts(views,'ＡＢＣ-２０２６','all')[0].contract.id,'A');assert.equal(filterFinanceContracts(views,'상세설계 고객 A','sale').length,1);assert.equal(filterFinanceContracts(views,'','purchase')[0].contract.id,'B');assert.equal(filterFinanceContracts(views,'없는 거래처','all').length,0);assert.deepEqual(views,before);
});

test('잘못된 연결은 0원으로 숨기지 않고 검증 오류로 반환한다',()=>{
 const data=base();data.invoices=[invoice('one',1100)];data.allocations=[{id:'bad',invoiceId:'one',bankTransactionId:'missing',amount:100}];assert.throws(()=>projectFinanceContracts(data),/입출금 거래/);
 const overflow=base();overflow.invoices=[invoice('huge-one',Number.MAX_SAFE_INTEGER),invoice('huge-two',1)];assert.throws(()=>projectFinanceContracts(overflow),/정수|범위/);
});
