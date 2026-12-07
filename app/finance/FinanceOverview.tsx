"use client";
import { useMemo,useState } from "react";
import { useScopedState } from '../ui/useScopedState';
import "./finance-overview.css";
import { formatWon } from "./FinanceForms";
import {
assertValidFinanceData,bankTransactionRemaining,computeForecast,evidenceChecklist,
financeToday,invoiceBalance,matchSuggestions,type FinanceData,type FinanceInvoice,
} from "./model";

export interface FinanceOverviewProps {
  data: FinanceData;
  editable: boolean;
  search: string;
  onAllocate: (invoiceId: string, bankId?: string) => void;
  onOpenBank: () => void;
  onOpenContracts: () => void;
  onOpenInvoice: (invoice: FinanceInvoice) => void;
}
export interface FinanceOverviewFilters {
  direction?: "all" | "sale" | "purchase";
  unsettledOnly?: boolean;
  year?: "all" | number;
  search?: string;
}
const normalized = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const invoiceState = (row: ReturnType<typeof invoiceBalance>) => {
  if (row.status === "canceled") return "취소";
  if (row.status === "paid") return row.creditOffsetAmount > 0 && row.cashAllocatedAmount === 0 ? "상계 완료" : "정산 완료";
  return row.status === "partial" ? "부분 정산" : "미정산";
};
/** Pure projection. Gross cash obligations and signed document totals are never mixed. */
export function financeOverviewProjection(data: FinanceData, filters: FinanceOverviewFilters = {}) {
  assertValidFinanceData(data);
  const contractNames = new Map(data.contracts.map(item => [item.id, item.name]));
  const accounts = new Map(data.bankAccounts.map(item => [item.id, item.name]));
  const transactions = new Map(data.bankTransactions.map(item => [item.id, item]));
  const allRows = data.invoices.map(invoice => {
    const balance = invoiceBalance(data, invoice.id);
    const cashRemaining = balance.outstandingAmount * (invoice.direction === "sale" ? 1 : -1);
    const allocations = data.allocations.filter(item => item.invoiceId === invoice.id).map(allocation => {
      const transaction = transactions.get(allocation.bankTransactionId)!;
      return { id: allocation.id, date: transaction.date, accountName: accounts.get(transaction.bankAccountId) ?? "", amount: allocation.amount, incoming: transaction.amount > 0 };
    }).sort((a, b) => a.date.localeCompare(b.date));
    return { invoice, balance, cashRemaining, contractName: invoice.contractId ? contractNames.get(invoice.contractId) ?? "" : "", allocations };
  });
  const query = normalized(filters.search ?? "");
  const rows = allRows.filter(row => {
    if (filters.direction && filters.direction !== "all" && row.invoice.direction !== filters.direction) return false;
    if (filters.unsettledOnly && (row.balance.status === "canceled" || row.balance.outstandingAmount === 0)) return false;
    if (filters.year && filters.year !== "all" && Number(row.invoice.issueDate.slice(0, 4)) !== filters.year) return false;
    return !query || normalized([row.invoice.counterparty, row.invoice.businessNumber, row.invoice.itemName, row.invoice.approvalNumber, row.invoice.originalApprovalNumber, row.invoice.issueDate, row.invoice.memo, row.contractName].filter(Boolean).join(" ")).includes(query);
  }).sort((a, b) => b.invoice.issueDate.localeCompare(a.invoice.issueDate) || a.invoice.counterparty.localeCompare(b.invoice.counterparty, "ko") || a.invoice.id.localeCompare(b.invoice.id));
  const unallocated = data.bankTransactions.map(transaction => ({ transaction, remaining: bankTransactionRemaining(data, transaction.id) })).filter(item => item.remaining !== 0);
  const totals = (side: "sale" | "purchase") => {
    const documents = rows.filter(row => row.invoice.direction === side && row.invoice.status === "issued");
    return { count: documents.length, supplyAmount: sum(documents.map(row => row.invoice.supplyAmount)), vatAmount: sum(documents.map(row => row.invoice.vatAmount)), totalAmount: sum(documents.map(row => row.invoice.totalAmount)) };
  };
  return {
    rows,
    receivable: sum(allRows.map(row => Math.max(0, row.cashRemaining))),
    payable: sum(allRows.map(row => Math.max(0, -row.cashRemaining))),
    unallocatedCount: unallocated.length,
    unallocatedIncoming: sum(unallocated.map(item => Math.max(0, item.remaining))),
    unallocatedOutgoing: sum(unallocated.map(item => Math.max(0, -item.remaining))),
    missingEvidenceContracts: data.contracts.filter(item => item.status !== "canceled" && evidenceChecklist(data, "contract", item.id).some(required => !required.present)).length,
    sales: totals("sale"),
    purchases: totals("purchase"),
    canceledCount: rows.filter(row => row.invoice.status === "canceled").length,
  };
}

export default function FinanceOverview({ data, editable, search, onAllocate, onOpenBank, onOpenContracts, onOpenInvoice }: FinanceOverviewProps) {
  const currentYear = Number(financeToday().slice(0, 4));
  const [direction, setDirection] = useState<"all" | "sale" | "purchase">("all");
  const [unsettledOnly, setUnsettledOnly] = useState(false);
  const [periodYear, setPeriodYear] = useState<"all" | number>("all");
  const [forecastYear, setForecastYear] = useState(currentYear);
  const [rowsShown, setRowsShown] = useScopedState(JSON.stringify([direction,unsettledOnly,periodYear,search]),()=>100);
  const projection = useMemo(() => financeOverviewProjection(data, { direction, unsettledOnly, year: periodYear, search }), [data, direction, unsettledOnly, periodYear, search]);
  const forecast = useMemo(() => computeForecast(data, forecastYear), [data, forecastYear]);
  const suggestions = useMemo(() => matchSuggestions(data), [data]);
  const invoiceById = useMemo(() => new Map(data.invoices.map(item => [item.id, item])), [data.invoices]);
  const transactionById = useMemo(() => new Map(data.bankTransactions.map(item => [item.id, item])), [data.bankTransactions]);
  const accountById = useMemo(() => new Map(data.bankAccounts.map(item => [item.id, item])), [data.bankAccounts]);
  const years = [...new Set([currentYear, Math.min(2199, currentYear + 1), ...data.invoices.map(item => Number(item.issueDate.slice(0, 4)))])].sort((a, b) => b - a);
  const forecastEnds = [currentYear, Math.min(2199, currentYear + 1), forecastYear, ...data.contracts.flatMap(item => [Number(item.startDate.slice(0, 4)), ...(item.endDate ? [Number(item.endDate.slice(0, 4))] : [])]), ...years];
  const firstYear = Math.max(1900, Math.min(...forecastEnds)), lastYear = Math.min(2199, Math.max(...forecastEnds));
  const forecastYears = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => lastYear - index);

  return <section className="finance-overview">
    <div className="finance-section-head finance-overview-head"><div><h2>전체 현황</h2><p>미정산 금액은 전체 기간 기준입니다.</p></div><div className="finance-overview-head-actions"><button type="button" className="ghost" onClick={onOpenContracts}>계약·거래 관리</button><button type="button" className="ghost" onClick={onOpenBank}>계좌·미연결 입출금</button></div></div>

    <div className="finance-kpis finance-overview-kpis">
      <article><span>받을 금액</span><strong>{formatWon(projection.receivable)}</strong><small>매출 미수금 · 매입 환급금</small></article>
      <article><span>지급·환급할 금액</span><strong>{formatWon(projection.payable)}</strong><small>매입 미지급금 · 매출 환급금</small></article>
      <article><span>미배분 입출금</span><strong>{projection.unallocatedCount.toLocaleString("ko-KR")}건</strong><small>입금 {formatWon(projection.unallocatedIncoming)}<br />출금 {formatWon(projection.unallocatedOutgoing)}</small><button type="button" className="finance-text-button" onClick={onOpenBank}>원장 확인</button></article>
      <article><span>필수 증빙 부족 계약</span><strong>{projection.missingEvidenceContracts.toLocaleString("ko-KR")}건</strong><small>휴지통·등록 대기 파일은 제외</small><button type="button" className="finance-text-button" onClick={onOpenContracts}>계약 확인</button></article>
    </div>

    <section className="finance-overview-ledger" aria-label="전체 계산서 목록">
      <div className="finance-section-head"><h3>전체 계산서</h3><small>작성일 기준 · 금액은 부가세 포함 원 단위</small></div>
      <div className="finance-overview-filters">
        <div className="finance-overview-segments" role="group" aria-label="매출·매입 구분">{([['all', '전체'], ['sale', '매출'], ['purchase', '매입']] as const).map(([value, title]) => <button type="button" key={value} className={direction === value ? "active" : ""} aria-pressed={direction === value} onClick={() => setDirection(value)}>{title}</button>)}</div>
        <label className="finance-overview-unsettled"><input type="checkbox" checked={unsettledOnly} onChange={event => setUnsettledOnly(event.target.checked)} />미정산만</label>
        <label className="finance-overview-period">작성 연도<select value={periodYear} onChange={event => setPeriodYear(event.target.value === "all" ? "all" : Number(event.target.value))}><option value="all">전체 기간</option>{years.map(year => <option key={year} value={year}>{year}년</option>)}</select></label>
        <span className="finance-overview-result-count">{projection.rows.length.toLocaleString("ko-KR")}건{projection.canceledCount > 0 ? ` · 취소 ${projection.canceledCount}건` : ""}</span>
      </div>

      <div className="finance-table-wrap finance-overview-ledger-wrap"><table className="finance-table finance-overview-table">
        <caption className="finance-overview-sr-only">계산서 작성금액과 실제 입출금, 비현금 상계, 미정산액을 구분한 목록</caption>
        <thead><tr><th scope="col">구분·상태</th><th scope="col">작성일</th><th scope="col">거래처·품목</th><th scope="col" className="numeric">공급가액</th><th scope="col" className="numeric">부가세</th><th scope="col" className="numeric">총액</th><th scope="col">실제 입출금</th><th scope="col" className="numeric">감액 상계</th><th scope="col" className="numeric">미정산액</th>{editable && <th scope="col">관리</th>}</tr></thead>
        <tbody>{projection.rows.slice(0, rowsShown).map(row => <tr key={row.invoice.id} className={row.invoice.status === "canceled" ? "is-canceled" : ""}>
          <td><span className={`finance-overview-side is-${row.invoice.direction}`}>{row.invoice.direction === "sale" ? "매출" : "매입"}{row.invoice.kind === "credit" ? " 감액" : ""}</span><span className={`finance-badge ${row.balance.status}`}>{invoiceState(row.balance)}</span></td>
          <td className="finance-overview-date"><time dateTime={row.invoice.issueDate}>{row.invoice.issueDate}</time>{row.invoice.dueDate && <small>예정 {row.invoice.dueDate}</small>}</td>
          <td className="finance-overview-party"><span>{row.invoice.counterparty}</span><small>{row.invoice.itemName}</small>{row.contractName && <small className="finance-overview-contract">계약 · {row.contractName}</small>}{row.invoice.memo && <small>{row.invoice.memo}</small>}</td>
          <td className="numeric">{formatWon(row.invoice.supplyAmount)}</td><td className="numeric">{formatWon(row.invoice.vatAmount)}</td><td className="numeric">{formatWon(row.invoice.totalAmount)}</td>
          <td>{row.allocations.length ? row.allocations.map(allocation => <div className="finance-overview-cash" key={allocation.id}><time dateTime={allocation.date}>{allocation.date}</time><small>{allocation.accountName} · {allocation.incoming ? "입금" : "출금"}</small><span>{formatWon(allocation.amount)}</span></div>) : <span className="finance-overview-dash">—</span>}</td>
          <td className="numeric">{row.balance.creditOffsetAmount > 0 ? formatWon(row.balance.creditOffsetAmount) : "—"}</td>
          <td className={`numeric finance-overview-remaining ${row.cashRemaining < 0 ? "is-payable" : ""}`}>{formatWon(Math.abs(row.balance.outstandingAmount))}{row.balance.outstandingAmount !== 0 && <small>{row.cashRemaining > 0 ? "받을 금액" : "지급·환급"}</small>}</td>
          {editable && <td><div className="finance-row-actions"><button type="button" className="ghost" onClick={() => onOpenInvoice(row.invoice)}>{row.invoice.contractId ? "계약에서 확인" : "계약 연결"}</button>{row.balance.status !== "canceled" && row.balance.outstandingAmount !== 0 && <button type="button" className="finance-text-button" onClick={() => onAllocate(row.invoice.id)}>{row.cashRemaining > 0 ? "입금 연결" : "지급·환급 연결"}</button>}</div></td>}
        </tr>)}{projection.rows.length === 0 && <tr><td className="finance-empty" colSpan={editable ? 10 : 9}>조건에 맞는 계산서가 없습니다.</td></tr>}</tbody>
        {projection.rows.length > 0 && <tfoot>{([['sale', '매출', projection.sales], ['purchase', '매입', projection.purchases]] as const).map(([side, title, amounts]) => amounts.count > 0 && <tr key={side}><th colSpan={3} scope="row">목록 {title} 발행액 · {amounts.count}건 <small>취소 제외 · 감액 포함</small></th><td className="numeric">{formatWon(amounts.supplyAmount)}</td><td className="numeric">{formatWon(amounts.vatAmount)}</td><td className="numeric">{formatWon(amounts.totalAmount)}</td><td colSpan={editable ? 4 : 3} /></tr>)}</tfoot>}
      </table></div>
      <div className="finance-table-footer"><span>{Math.min(rowsShown, projection.rows.length).toLocaleString("ko-KR")} / {projection.rows.length.toLocaleString("ko-KR")}건</span>{projection.rows.length > rowsShown && <button type="button" className="ghost" onClick={() => setRowsShown(previous => previous + 100)}>100건 더 보기</button>}</div>
    </section>

    <details className="finance-overview-disclosure">
      <summary><span><strong>연간 실적·예상</strong><small>계산서 작성일 기준 · 부가세 포함, 은행 입출금 합계와 다릅니다.</small></span><span className="finance-overview-summary-meta">{forecastYear}년</span></summary>
      <div className="finance-overview-detail-body">
        <div className="finance-overview-year-controls"><label>대상 연도<select value={forecastYear} onChange={event => { const next = Number(event.target.value); if (Number.isInteger(next) && next >= 1900 && next <= 2199) setForecastYear(next); }}>{forecastYears.map(year => <option key={year} value={year}>{year}년{year === currentYear ? " · 올해" : year === currentYear + 1 ? " · 내년" : ""}</option>)}</select></label><button type="button" className="ghost" aria-pressed={forecastYear === currentYear} onClick={() => setForecastYear(currentYear)}>올해</button><button type="button" className="ghost" aria-pressed={forecastYear === Math.min(2199, currentYear + 1)} onClick={() => setForecastYear(Math.min(2199, currentYear + 1))}>내년</button></div>
        {forecast.issues.length > 0 && <div className="finance-warning" role="status">{forecast.issues.map(issue => <p key={`${issue.code}:${issue.path}`}>{issue.message}</p>)}</div>}
        <div className="finance-table-wrap finance-overview-forecast-wrap"><table className="finance-table finance-small-table finance-overview-forecast-table"><thead><tr><th scope="col">월</th><th scope="col" className="numeric">매출 발행</th><th scope="col" className="numeric">매출 예상</th><th scope="col" className="numeric">매출 합계</th><th scope="col" className="numeric">매입 발행</th><th scope="col" className="numeric">매입 예상</th><th scope="col" className="numeric">매입 합계</th><th scope="col" className="numeric">차액</th></tr></thead><tbody>{forecast.months.map(month => <tr key={month.month}><th scope="row">{month.month.slice(5)}월</th><td className="numeric">{formatWon(month.salesIssued)}</td><td className="numeric">{formatWon(month.salesExpected)}</td><td className="numeric">{formatWon(month.salesTotal)}</td><td className="numeric">{formatWon(month.purchaseIssued)}</td><td className="numeric">{formatWon(month.purchaseExpected)}</td><td className="numeric">{formatWon(month.purchaseTotal)}</td><td className="numeric">{formatWon(month.net)}</td></tr>)}</tbody><tfoot><tr><th scope="row">합계</th><td className="numeric">{formatWon(forecast.salesIssued)}</td><td className="numeric">{formatWon(forecast.salesExpected)}</td><td className="numeric">{formatWon(forecast.salesTotal)}</td><td className="numeric">{formatWon(forecast.purchaseIssued)}</td><td className="numeric">{formatWon(forecast.purchaseExpected)}</td><td className="numeric">{formatWon(forecast.purchaseTotal)}</td><td className="numeric">{formatWon(forecast.net)}</td></tr></tfoot></table></div>
      </div>
    </details>

    <details className="finance-overview-disclosure">
      <summary><span><strong>입출금 연결 후보 <b>{suggestions.length}건</b></strong><small>거래처·잔액·기간이 일치하는 유일 후보입니다. 자동 저장하지 않습니다.</small></span></summary>
      <div className="finance-overview-detail-body">{suggestions.length === 0 ? <p className="finance-empty">확실한 연결 후보가 없습니다. 계좌·미연결 입출금에서 직접 확인할 수 있습니다.</p> : <ul className="finance-overview-suggestions">{suggestions.slice(0, 50).map(suggestion => {
        const invoice = invoiceById.get(suggestion.invoiceId)!, transaction = transactionById.get(suggestion.bankTransactionId)!, account = accountById.get(transaction.bankAccountId);
        return <li key={`${suggestion.invoiceId}:${suggestion.bankTransactionId}`}><div><strong>{invoice.counterparty} · {formatWon(suggestion.amount)}</strong><span>계산서 {invoice.issueDate} · {invoice.itemName}</span><small>{transaction.amount > 0 ? "입금" : "출금"} {transaction.date} · {account?.name} · {transaction.counterparty}</small></div>{editable && <button type="button" className="ghost" onClick={() => onAllocate(suggestion.invoiceId, suggestion.bankTransactionId)}>확인 후 배분</button>}</li>;
      })}</ul>}{suggestions.length > 50 && <p className="finance-hint">우선 50건을 표시했습니다. 나머지는 계좌·미연결 입출금에서 확인할 수 있습니다.</p>}<button type="button" className="finance-text-button" onClick={onOpenBank}>입출금 원장 열기</button></div>
    </details>
  </section>;
}
