"use client";
import { useEffect,useLayoutEffect,useRef,useState,type FormEvent,type InputHTMLAttributes,type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useScopedState } from '../ui/useScopedState';
import { contractScheduleKey,financeToday,type FinanceBankAccount,type FinanceBankTransaction,type FinanceContract,type FinanceInvoice } from "./model";
export const DOCUMENTS: Record<string, string> = { contract: "계약서", scope: "과업지시서", report: "결과보고서", quote: "견적서", statement: "거래명세서", invoice: "세금계산서", other: "기타 증빙" };
export const newFinanceId = () => crypto.randomUUID();
export const formatWon = (value: number) => `${value.toLocaleString("ko-KR")}원`;
/** Native date/month controls may emit input before change. Commit either path, including blur. */
function CalendarInput({ onValue, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "onInput" | "onBlur"> & {onValue:(value:string)=>void}) {
    const capture=(event:FormEvent<HTMLInputElement>)=>onValue(event.currentTarget.value);
    return <input {...props} onInput={capture} onChange={capture} onBlur={capture}/>;
}
export function MoneyField({ label, value, onChange, required = false }: {
    label: string;
    value: number;
    onChange: (value: number) => void;
    required?: boolean;
}) {
    const [text, setText] = useScopedState(value,()=>String(value));
    return <label>{label}<span className="finance-money-input"><input aria-label={label} inputMode="decimal" required={required} value={text} onFocus={() => { if (value === 0)
        setText(""); }} onChange={event => { const next = event.target.value.replaceAll(",", ""); if (!/^-?\d*$/.test(next))
        return; setText(next); if (next !== "" && next !== "-")
        onChange(Number(next));
    else
        onChange(0); }} onBlur={() => setText(String(value))}/><span>원</span></span></label>;
}
export function FinanceDialog({ title, onClose, children }: {
    title: string;
    onClose: () => void;
    children: ReactNode;
}) {
    const ref = useRef<HTMLElement | null>(null), close = useRef(onClose);
    useLayoutEffect(()=>{close.current = onClose;},[onClose]);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        document.body.dataset.overlayCount = String(Number(document.body.dataset.overlayCount || 0) + 1);
        document.body.classList.add("overlay-open");
        const key = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                close.current();
            }
            if (event.key !== "Tab")
                return;
            const nodes = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href]') || []);
            if (!nodes.length)
                return;
            if (event.shiftKey && document.activeElement === nodes[0]) {
                event.preventDefault();
                nodes.at(-1)?.focus();
            }
            if (!event.shiftKey && document.activeElement === nodes.at(-1)) {
                event.preventDefault();
                nodes[0].focus();
            }
        };
        document.addEventListener("keydown", key);
        ref.current?.querySelector<HTMLElement>("input,select,button")?.focus();
        return () => { document.removeEventListener("keydown", key); const n = Math.max(0, Number(document.body.dataset.overlayCount || 1) - 1); if (n)
            document.body.dataset.overlayCount = String(n);
        else {
            delete document.body.dataset.overlayCount;
            document.body.classList.remove("overlay-open");
        } ; previous?.focus(); };
    }, []);
    if (typeof document === "undefined")
        return null;
    return createPortal(<div className="finance-overlay"><button type="button" className="finance-overlay-dismiss" aria-label={`${title} 닫기`} onClick={onClose}/><section ref={ref} className="finance-dialog" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button type="button" className="ghost" aria-label="닫기" onClick={onClose}>×</button></header>{children}</section></div>, document.body);
}
function Form({ children, onSubmit, onClose }: {
    children: ReactNode;
    onSubmit: () => void;
    onClose: () => void;
}) {
    const [error, setError] = useState("");
    return <form onSubmit={event => { event.preventDefault(); try {
        onSubmit();
    }
    catch (cause) {
        setError(cause instanceof Error ? cause.message : "입력 내용을 확인해주세요.");
    } }}>{children}{error && <p role="alert" className="finance-error">{error}</p>}<div className="finance-dialog-actions"><button type="button" className="ghost" onClick={onClose}>취소</button><button className="primary" type="submit">작성 내용 반영</button></div></form>;
}
export function DocumentFields({ value, onChange }: {
    value: string[];
    onChange: (docs: string[]) => void;
}) {
    return <fieldset className="finance-document-fields"><legend>필요 증빙</legend>{Object.entries(DOCUMENTS).map(([key, label]) => <label key={key}><input type="checkbox" checked={value.includes(key)} onChange={event => onChange(event.target.checked ? [...value, key] : value.filter(item => item !== key))}/>{label}</label>)}</fieldset>;
}
export function ContractForm({ value, onSubmit, onClose }: {
    value?: FinanceContract;
    onSubmit: (contract: FinanceContract) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<FinanceContract>(value ? structuredClone(value) : { id: newFinanceId(), name: "", direction: "sale", counterparty: "", startDate: financeToday(), totalAmount: 0, status: "active", requiredDocuments: ["contract"] });
    const patch = (next: Partial<FinanceContract>) => setDraft(old => ({ ...old, ...next }));
    return <Form onSubmit={() => onSubmit(draft)} onClose={onClose}><div className="finance-form-grid">
    <label>구분<select value={draft.direction} onChange={e => patch({ direction: e.target.value as FinanceContract["direction"] })}><option value="sale">매출 계약</option><option value="purchase">매입 계약</option></select></label>
    <label>상태<select value={draft.status} onChange={e => patch({ status: e.target.value as FinanceContract["status"] })}><option value="active">진행 중</option><option value="completed">완료</option><option value="canceled">취소</option></select></label>
    <label>계약명·용역명<input required value={draft.name} onChange={e => patch({ name: e.target.value })}/></label><label>거래처<input required value={draft.counterparty} onChange={e => patch({ counterparty: e.target.value })}/></label>
    <label>시작일<CalendarInput type="date" required value={draft.startDate} onValue={value => patch({ startDate: value })}/></label><label>종료일<CalendarInput type="date" value={draft.endDate || ""} onValue={value => patch({ endDate: value || undefined })}/></label>
    <MoneyField label="계약 총액" value={draft.totalAmount} onChange={totalAmount => patch({ totalAmount })}/><label>예상 청구·입금 기한<CalendarInput type="date" value={draft.expectedDate || ""} onValue={value => patch({ expectedDate: value || undefined })}/></label>
    <label className="finance-wide">메모<textarea value={draft.memo || ""} onChange={e => patch({ memo: e.target.value })}/></label>
  </div><label className="finance-check"><input type="checkbox" checked={!!draft.recurrence} onChange={e => patch({ recurrence: e.target.checked ? { intervalMonths: 1, dayOfMonth: 25, amount: 0 } : undefined })}/>반복 계약</label>
  {draft.recurrence && <div className="finance-form-grid finance-subform"><label>반복 주기<select value={draft.recurrence.intervalMonths} onChange={e => patch({ recurrence: { ...draft.recurrence!, intervalMonths: Number(e.target.value) } })}><option value="1">매월</option><option value="3">분기마다</option><option value="6">반기마다</option><option value="12">매년</option></select></label><label>매회 예상일<input type="number" min="1" max="31" value={draft.recurrence.dayOfMonth} onChange={e => patch({ recurrence: { ...draft.recurrence!, dayOfMonth: Number(e.target.value) } })}/></label><MoneyField label="회당 예상 총액" value={draft.recurrence.amount} onChange={amount => patch({ recurrence: { ...draft.recurrence!, amount } })}/><label>반복 종료월<CalendarInput type="month" value={draft.recurrence.endMonth || ""} onValue={value => patch({ recurrence: { ...draft.recurrence!, endMonth: value || undefined } })}/></label></div>}
  <DocumentFields value={draft.requiredDocuments} onChange={requiredDocuments => patch({ requiredDocuments })}/><button className="ghost" type="button" onClick={() => patch({ requiredDocuments: ["contract", "scope", "report"] })}>용역 필수 증빙 선택</button></Form>;
}
export function InvoiceForm({ value, contracts, onSubmit, onClose }: {
    value?: FinanceInvoice;
    contracts: FinanceContract[];
    onSubmit: (invoice: FinanceInvoice) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<FinanceInvoice>(value ? structuredClone(value) : { id: newFinanceId(), direction: "sale", counterparty: "", itemName: "", issueDate: financeToday(), supplyAmount: 0, vatAmount: 0, totalAmount: 0, kind: "invoice", status: "issued" });
    const patch = (next: Partial<FinanceInvoice>) => setDraft(old => { const merged = { ...old, ...next }; return { ...merged, totalAmount: merged.supplyAmount + merged.vatAmount }; });
    const selected = contracts.find(c => c.id === draft.contractId);
    return <Form onSubmit={() => onSubmit(draft)} onClose={onClose}><div className="finance-form-grid">
    <label>구분<select value={draft.direction} onChange={e => patch({ direction: e.target.value as FinanceInvoice["direction"], contractId: undefined, scheduleKey: undefined })}><option value="sale">매출</option><option value="purchase">매입</option></select></label>
    <label>연결 계약<select value={draft.contractId || ""} onChange={e => { const contract = contracts.find(c => c.id === e.target.value); patch({ contractId: contract?.id, counterparty: contract?.counterparty || draft.counterparty, itemName: contract?.name || draft.itemName, scheduleKey: undefined }); }}><option value="">미연결</option>{contracts.filter(c => c.direction === draft.direction).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label>거래처<input required value={draft.counterparty} onChange={e => patch({ counterparty: e.target.value })}/></label><label>사업자등록번호<input inputMode="numeric" value={draft.businessNumber || ""} onChange={e => patch({ businessNumber: e.target.value || undefined })}/></label>
    <label>세금계산서 작성일<CalendarInput type="date" required value={draft.issueDate} onValue={value => patch({ issueDate: value })}/></label><label>입금·지급 예정일<CalendarInput type="date" value={draft.dueDate || ""} onValue={value => patch({ dueDate: value || undefined })}/></label>
    <label className="finance-wide">용역명·세금계산서 품목명<input required value={draft.itemName} onChange={e => patch({ itemName: e.target.value })}/></label>
    <MoneyField label="공급가액" value={draft.supplyAmount} onChange={supplyAmount => patch({ supplyAmount })}/><MoneyField label="부가세" value={draft.vatAmount} onChange={vatAmount => patch({ vatAmount })}/>
    <div><span className="finance-field-label">총지급액</span><output className="finance-total-output">{formatWon(draft.totalAmount)}</output></div><div className="finance-form-action"><button className="ghost" type="button" onClick={() => patch({ vatAmount: Math.trunc(draft.supplyAmount / 10) })}>부가세 10% 계산</button></div>
    <label>종류<select value={draft.kind} onChange={e => patch({ kind: e.target.value as FinanceInvoice["kind"] })}><option value="invoice">일반 계산서</option><option value="credit">음수 수정계산서·환급</option></select></label><label>승인번호<input value={draft.approvalNumber || ""} onChange={e => patch({ approvalNumber: e.target.value || undefined })}/></label>
    {selected?.recurrence && <label className="finance-wide">반복 계약 연결월<CalendarInput type="month" value={draft.scheduleKey?.split(":").at(-1) || ""} onValue={value => patch({ scheduleKey: value ? contractScheduleKey(selected.id, value) : undefined })}/><small>발급분과 같은 월의 예상액이 중복 집계되지 않도록 지정합니다.</small></label>}
    <label className="finance-wide">메모<textarea value={draft.memo || ""} onChange={e => patch({ memo: e.target.value })}/></label>
  </div><DocumentFields value={draft.requiredDocuments || []} onChange={requiredDocuments => patch({ requiredDocuments })}/>{draft.kind === "credit" && <p className="finance-hint">수정계산서의 공급가액과 부가세는 원본의 음수 금액 그대로 입력합니다. 일반 계산서를 임의로 삭제하거나 상계하지 않습니다.</p>}</Form>;
}
export function AccountForm({ value, onSubmit, onClose }: {
    value?: FinanceBankAccount;
    onSubmit: (account: FinanceBankAccount) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<FinanceBankAccount>(value ? structuredClone(value) : { id: newFinanceId(), name: "", bankName: "신한은행", accountNumber: "", active: true });
    return <Form onSubmit={() => onSubmit(draft)} onClose={onClose}><div className="finance-form-grid"><label>계좌 별명<input required value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })}/></label><label>은행<input required value={draft.bankName} onChange={e => setDraft({ ...draft, bankName: e.target.value })}/></label><label className="finance-wide">회사 계좌번호<input required inputMode="numeric" value={draft.accountNumber} onChange={e => setDraft({ ...draft, accountNumber: e.target.value.replace(/[\s-]/g, "") })}/></label><label className="finance-check"><input type="checkbox" checked={draft.active} onChange={e => setDraft({ ...draft, active: e.target.checked })}/>사용 중</label></div></Form>;
}
export function BankForm({ value, accounts, onSubmit, onClose }: {
    value?: FinanceBankTransaction;
    accounts: FinanceBankAccount[];
    onSubmit: (transaction: FinanceBankTransaction) => void;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<FinanceBankTransaction>(value ? structuredClone(value) : { id: newFinanceId(), bankAccountId: accounts.find(a => a.active)?.id || "", date: financeToday(), amount: 0, counterparty: "" }), [flow, setFlow] = useState(value && value.amount < 0 ? "out" : "in");
    return <Form onSubmit={() => onSubmit({ ...draft, amount: Math.abs(draft.amount) * (flow === "out" ? -1 : 1) })} onClose={onClose}><div className="finance-form-grid"><label>회사 계좌<select required value={draft.bankAccountId} onChange={e => setDraft({ ...draft, bankAccountId: e.target.value })}><option value="">선택</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name} · {a.bankName}</option>)}</select></label><label>입출금 구분<select value={flow} onChange={e => setFlow(e.target.value)}><option value="in">입금</option><option value="out">출금</option></select></label><label>거래일<CalendarInput type="date" required value={draft.date} onValue={value => setDraft(old => ({ ...old, date: value }))}/></label><label>입출금 표시명<input required value={draft.counterparty} onChange={e => setDraft({ ...draft, counterparty: e.target.value })}/></label><MoneyField label="거래 금액" value={Math.abs(draft.amount)} onChange={amount => setDraft({ ...draft, amount: Math.abs(amount) })}/><label>은행 거래번호<input value={draft.bankReference || ""} onChange={e => setDraft({ ...draft, bankReference: e.target.value || undefined })}/></label><label className="finance-wide">메모<textarea value={draft.memo || ""} onChange={e => setDraft({ ...draft, memo: e.target.value })}/></label></div></Form>;
}
