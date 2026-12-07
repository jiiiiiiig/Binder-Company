/** Finance is deliberately independent of BINDER's HR/app_state payload. Amounts are integer KRW. */
export type FinanceDirection = "sale" | "purchase";
export type FinanceEntityType = "contract" | "invoice" | "bankTransaction" | "bankAccount";
export type FinanceDocumentType = string;
export interface FinanceSourceIdentity {
  fingerprint: string;
  fileName?: string;
  rowNumber?: number;
  importBatchId?: string;
}
export interface FinanceExpectedPayment { id: string; dueDate: string; amount: number }
export interface FinanceRecurrence {
  intervalMonths: number;
  dayOfMonth: number;
  amount: number;
  startMonth?: string;
  endMonth?: string;
}
export interface FinanceContract {
  id: string;
  name: string;
  direction: FinanceDirection;
  counterparty: string;
  startDate: string;
  endDate?: string;
  totalAmount: number;
  expectedDate?: string;
  recurrence?: FinanceRecurrence;
  schedule?: FinanceExpectedPayment[];
  requiredDocuments: FinanceDocumentType[];
  status: "active" | "completed" | "canceled";
  memo?: string;
}
export interface FinanceInvoice {
  id: string;
  direction: FinanceDirection;
  contractId?: string;
  counterparty: string;
  businessNumber?: string;
  itemName: string;
  issueDate: string;
  dueDate?: string;
  supplyAmount: number;
  vatAmount: number;
  totalAmount: number;
  kind: "invoice" | "credit";
  status: "issued" | "canceled";
  approvalNumber?: string;
  /** Original tax approval number on a correcting invoice; not a second unique approval ID. */
  originalApprovalNumber?: string;
  /** A generated contract occurrence key; multiple invoices may fulfill one occurrence. */
  scheduleKey?: string;
  requiredDocuments?: FinanceDocumentType[];
  memo?: string;
  source?: FinanceSourceIdentity;
}
export interface FinanceBankAccount {
  id: string;
  name: string;
  bankName: string;
  /** Store as text to preserve leading zeros. The UI may mask it. */
  accountNumber: string;
  active: boolean;
  memo?: string;
}
export interface FinanceBankTransaction {
  id: string;
  bankAccountId: string;
  date: string;
  /** Company's incoming cash is positive; outgoing cash is negative. */
  amount: number;
  counterparty: string;
  bankReference?: string;
  memo?: string;
  source?: FinanceSourceIdentity;
}
export interface FinanceAllocation {
  id: string;
  invoiceId: string;
  bankTransactionId: string;
  /** Always a positive absolute settlement amount, including credits/refunds. */
  amount: number;
}
/** Non-cash reduction of an unpaid original invoice by a negative correcting invoice. */
export interface FinanceCreditOffset {
  id: string;
  invoiceId: string;
  creditInvoiceId: string;
  amount: number;
}
/** Server-owned metadata. Client state saves must not create or modify attachment records. */
export interface FinanceAttachment {
  id: string;
  entityType: FinanceEntityType;
  entityId: string;
  documentType: FinanceDocumentType;
  path: string;
  fileName: string;
  mimeType: string;
  size: number;
  checksum: string;
  version: number;
  /** Metadata revision for concurrent trash/restore operations; not the original-file version. */
  revision?: number;
  status: "pending" | "active" | "trashed";
  createdAt: string;
  createdBy?: string;
  deletedAt?: string | null;
  previousAttachmentId?: string;
}
export interface FinanceData {
  schemaVersion: 1;
  contracts: FinanceContract[];
  invoices: FinanceInvoice[];
  bankAccounts: FinanceBankAccount[];
  bankTransactions: FinanceBankTransaction[];
  allocations: FinanceAllocation[];
  /** Optional for compatibility with earlier finance snapshots; omission means no offsets. */
  creditOffsets?: FinanceCreditOffset[];
  attachments: FinanceAttachment[];
}
export interface FinanceValidationIssue { code: string; path: string; message: string }
export interface FinanceValidationResult { valid: boolean; issues: FinanceValidationIssue[] }
export type FinanceInvoiceStatus = "canceled" | "unpaid" | "partial" | "paid";
export interface FinanceInvoiceBalance {
  totalAmount: number;
  /** Total settlement = bank allocations + non-cash credit offsets. */
  allocatedAmount: number;
  cashAllocatedAmount: number;
  creditOffsetAmount: number;
  /** Signed invoice remainder, not a net balance across invoices or counterparties. */
  outstandingAmount: number;
  status: FinanceInvoiceStatus;
}
export interface FinanceMatchSuggestion {
  invoiceId: string;
  bankTransactionId: string;
  amount: number;
  confidence: "exact";
  reasons: string[];
}
export interface FinanceCreditOffsetSuggestion {
  invoiceId: string;
  creditInvoiceId: string;
  amount: number;
  confidence: "exact";
  reasons: string[];
}
export interface FinanceEvidenceChecklistItem {
  documentType: string;
  present: boolean;
  attachments: FinanceAttachment[];
}
export interface FinanceForecastItem {
  key: string;
  contractId?: string;
  invoiceId?: string;
  direction: FinanceDirection;
  date: string;
  amount: number;
  kind: "issued" | "expected";
}
export interface FinanceForecastMonth {
  month: string;
  salesIssued: number;
  purchaseIssued: number;
  salesExpected: number;
  purchaseExpected: number;
  salesTotal: number;
  purchaseTotal: number;
  net: number;
}
export interface FinanceForecast {
  year: number;
  asOfDate: string;
  months: FinanceForecastMonth[];
  items: FinanceForecastItem[];
  salesIssued: number;
  purchaseIssued: number;
  salesExpected: number;
  purchaseExpected: number;
  salesTotal: number;
  purchaseTotal: number;
  net: number;
  issues: FinanceValidationIssue[];
}

export function emptyFinanceData(): FinanceData {
  return { schemaVersion: 1, contracts: [], invoices: [], bankAccounts: [], bankTransactions: [], allocations: [], creditOffsets: [], attachments: [] };
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const textValue = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const money = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);
const direction = (value: unknown): value is FinanceDirection => value === "sale" || value === "purchase";
const pad = (number: number) => String(number).padStart(2, "0");
export function isFinanceDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
const validMonth = (value: unknown): value is string => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && isFinanceDate(`${value}-01`);
/** KST calendar date; injectable time avoids test/environment timezone dependence. */
export function financeToday(now: Date = new Date()): string {
  if (!Number.isFinite(now.getTime())) throw new Error("유효하지 않은 현재 시각입니다.");
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const monthString = (number: number) => `${Math.floor(number / 12)}-${pad(number % 12 + 1)}`;
const monthDate = (month: string, day: number) => `${month}-${pad(Math.min(day, new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()))}`;
const approvalKey = (value: string) => value.normalize("NFKC").replace(/[\s-]/g, "").toUpperCase();
const counterpartyKey = (value: string) => value.normalize("NFKC").replace(/\s/g, "").toLowerCase();
const checkedSum = (values: number[]) => {
  let total = 0;
  for (const value of values) {
    if (!money(value) || !Number.isSafeInteger(total + value)) throw new Error("금액은 안전한 원 단위 정수 범위여야 합니다.");
    total += value;
  }
  return total;
};

/** Does not mutate, normalize, repair, or silently drop invalid imported/manual data. */
export function validateFinanceData(value: unknown): FinanceValidationResult {
  const issues: FinanceValidationIssue[] = [];
  const add = (code: string, path: string, message: string) => issues.push({ code, path, message });
  if (!record(value)) return { valid: false, issues: [{ code: "invalid_data", path: "", message: "매출매입 데이터 형식이 올바르지 않습니다." }] };
  if (value.schemaVersion !== 1) add("schema_version", "schemaVersion", "지원하지 않는 데이터 버전입니다.");
  const collections = ["contracts", "invoices", "bankAccounts", "bankTransactions", "allocations", "creditOffsets", "attachments"] as const;
  const rows: Record<typeof collections[number], Record<string, unknown>[]> = { contracts: [], invoices: [], bankAccounts: [], bankTransactions: [], allocations: [], creditOffsets: [], attachments: [] };
  const maps: Record<typeof collections[number], Map<string, Record<string, unknown>>> = { contracts: new Map(), invoices: new Map(), bankAccounts: new Map(), bankTransactions: new Map(), allocations: new Map(), creditOffsets: new Map(), attachments: new Map() };
  const requireText = (row: Record<string, unknown>, field: string, path: string) => { if (!textValue(row[field])) add("required", `${path}.${field}`, "필수 항목을 입력해주세요."); };
  const requireDate = (row: Record<string, unknown>, field: string, path: string, optional = false) => { if (!(optional && row[field] === undefined) && !isFinanceDate(row[field])) add("invalid_date", `${path}.${field}`, "날짜는 실제 달력의 YYYY-MM-DD 형식이어야 합니다."); };
  const requireMoney = (row: Record<string, unknown>, field: string, path: string, nonnegative = false) => { if (!money(row[field]) || (nonnegative && Number(row[field]) < 0)) add("invalid_money", `${path}.${field}`, "금액은 원 단위의 안전한 정수여야 합니다."); };
  const sourceKeys = { invoices: new Set<string>(), bankTransactions: new Set<string>() };
  const checkSource = (row: Record<string, unknown>, path: string, key: "invoices" | "bankTransactions") => {
    if (row.source === undefined) return;
    if (!record(row.source) || !textValue(row.source.fingerprint)) { add("source_identity", `${path}.source`, "가져온 원본의 행 식별값이 필요합니다."); return; }
    const fingerprint = row.source.fingerprint.trim();
    if (sourceKeys[key].has(fingerprint)) add("duplicate_source", `${path}.source.fingerprint`, "이미 등록된 원본 행입니다.");
    sourceKeys[key].add(fingerprint);
    if (row.source.rowNumber !== undefined && (!Number.isSafeInteger(row.source.rowNumber) || Number(row.source.rowNumber) < 1)) add("source_row", `${path}.source.rowNumber`, "원본 행 번호가 올바르지 않습니다.");
  };
  for (const collection of collections) {
    if (collection === "creditOffsets" && value.creditOffsets === undefined) continue;
    if (!Array.isArray(value[collection])) { add("invalid_collection", collection, "목록 형식이 필요합니다."); continue; }
    (value[collection] as unknown[]).forEach((row, index) => {
      const path = `${collection}[${index}]`;
      if (!record(row)) { add("invalid_record", path, "항목 형식이 올바르지 않습니다."); return; }
      rows[collection].push(row);
      if (!textValue(row.id)) add("required", `${path}.id`, "고유 식별값이 필요합니다.");
      else if (maps[collection].has(row.id)) add("duplicate_id", `${path}.id`, "중복된 고유 식별값입니다.");
      else maps[collection].set(row.id, row);
    });
  }
  for (const [index, row] of rows.contracts.entries()) {
    const path = `contracts[${index}]`;
    for (const field of ["name", "counterparty"]) requireText(row, field, path);
    if (!direction(row.direction)) add("invalid_direction", `${path}.direction`, "매출 또는 매입을 선택해주세요.");
    requireDate(row, "startDate", path); requireDate(row, "endDate", path, true); requireDate(row, "expectedDate", path, true);
    requireMoney(row, "totalAmount", path, true);
    if (!["active", "completed", "canceled"].includes(String(row.status))) add("invalid_status", `${path}.status`, "계약 상태가 올바르지 않습니다.");
    if (isFinanceDate(row.startDate) && isFinanceDate(row.endDate) && row.endDate < row.startDate) add("date_order", `${path}.endDate`, "종료일은 시작일보다 빠를 수 없습니다.");
    if (!Array.isArray(row.requiredDocuments) || row.requiredDocuments.some(item => !textValue(item)) || new Set(row.requiredDocuments).size !== row.requiredDocuments.length) add("invalid_checklist", `${path}.requiredDocuments`, "필수 증빙 종류는 중복 없는 목록이어야 합니다.");
    if (row.recurrence !== undefined) {
      const recurring = row.recurrence;
      if (!record(recurring)) add("invalid_recurrence", `${path}.recurrence`, "반복 청구 설정이 올바르지 않습니다.");
      else {
        if (!Number.isSafeInteger(recurring.intervalMonths) || Number(recurring.intervalMonths) < 1 || Number(recurring.intervalMonths) > 120) add("recurrence_interval", `${path}.recurrence.intervalMonths`, "반복 간격은 1~120개월 정수여야 합니다.");
        if (!Number.isSafeInteger(recurring.dayOfMonth) || Number(recurring.dayOfMonth) < 1 || Number(recurring.dayOfMonth) > 31) add("recurrence_day", `${path}.recurrence.dayOfMonth`, "반복일은 1~31일 정수여야 합니다.");
        requireMoney(recurring, "amount", `${path}.recurrence`, true);
        for (const field of ["startMonth", "endMonth"]) if (recurring[field] !== undefined && !validMonth(recurring[field])) add("invalid_month", `${path}.recurrence.${field}`, "연월은 YYYY-MM 형식이어야 합니다.");
        const start = recurring.startMonth ?? (typeof row.startDate === "string" ? row.startDate.slice(0, 7) : undefined);
        const end = recurring.endMonth ?? (typeof row.endDate === "string" ? row.endDate.slice(0, 7) : undefined);
        if (validMonth(start) && validMonth(end) && end < start) add("date_order", `${path}.recurrence.endMonth`, "반복 종료월은 시작월보다 빠를 수 없습니다.");
      }
    }
    if (row.schedule !== undefined) {
      if (!Array.isArray(row.schedule)) add("invalid_schedule", `${path}.schedule`, "예정 청구 목록이 필요합니다.");
      else {
        const ids = new Set<string>();
        row.schedule.forEach((payment, paymentIndex) => {
          const paymentPath = `${path}.schedule[${paymentIndex}]`;
          if (!record(payment)) { add("invalid_schedule", paymentPath, "예정 청구 형식이 올바르지 않습니다."); return; }
          requireText(payment, "id", paymentPath); requireDate(payment, "dueDate", paymentPath); requireMoney(payment, "amount", paymentPath, true);
          if (typeof payment.id === "string" && ids.has(payment.id)) add("duplicate_schedule", `${paymentPath}.id`, "예정 청구 식별값이 중복되었습니다.");
          if (typeof payment.id === "string") ids.add(payment.id);
        });
      }
    }
    if (row.recurrence !== undefined && Array.isArray(row.schedule) && row.schedule.length) add("ambiguous_schedule", `${path}.schedule`, "반복 청구와 개별 예정 청구는 동시에 사용하지 않습니다.");
  }
  const approvals = new Set<string>();
  for (const [index, row] of rows.invoices.entries()) {
    const path = `invoices[${index}]`;
    for (const field of ["counterparty", "itemName"]) requireText(row, field, path);
    requireDate(row, "issueDate", path); requireDate(row, "dueDate", path, true);
    if (!direction(row.direction)) add("invalid_direction", `${path}.direction`, "매출 또는 매입을 선택해주세요.");
    for (const field of ["supplyAmount", "vatAmount", "totalAmount"]) requireMoney(row, field, path);
    if (!["invoice", "credit"].includes(String(row.kind))) add("invalid_kind", `${path}.kind`, "일반 계산서 또는 감액 계산서를 선택해주세요.");
    if (!["issued", "canceled"].includes(String(row.status))) add("invalid_status", `${path}.status`, "발행 또는 취소 상태가 필요합니다.");
    if ([row.supplyAmount, row.vatAmount, row.totalAmount].every(money)) {
      const supply = Number(row.supplyAmount), vat = Number(row.vatAmount), total = Number(row.totalAmount);
      if (!Number.isSafeInteger(supply + vat) || supply + vat !== total) add("invoice_total", `${path}.totalAmount`, "공급가액과 부가세의 합이 총액과 다릅니다.");
      if (row.kind === "invoice" && (supply < 0 || vat < 0 || total < 0)) add("invoice_sign", path, "일반 계산서의 금액은 음수일 수 없습니다.");
      if (row.kind === "credit" && (supply > 0 || vat > 0 || total >= 0)) add("credit_sign", path, "감액·환급 계산서는 음수 금액으로 구분해주세요.");
    }
    if (row.contractId !== undefined) {
      const contract = typeof row.contractId === "string" ? maps.contracts.get(row.contractId) : undefined;
      if (!contract) add("reference", `${path}.contractId`, "연결할 계약을 찾을 수 없습니다.");
      else if (contract.direction !== row.direction) add("contract_direction", `${path}.direction`, "계약과 계산서의 매출·매입 구분이 다릅니다.");
    }
    if (row.scheduleKey !== undefined && (!textValue(row.scheduleKey) || !textValue(row.contractId))) add("schedule_reference", `${path}.scheduleKey`, "예정 청구 연결에는 계약 식별값이 필요합니다.");
    if (row.approvalNumber !== undefined) {
      if (!textValue(row.approvalNumber) || !approvalKey(String(row.approvalNumber))) add("approval_number", `${path}.approvalNumber`, "승인번호가 올바르지 않습니다.");
      else {
        const key = approvalKey(row.approvalNumber);
        if (approvals.has(key)) add("duplicate_approval", `${path}.approvalNumber`, "이미 등록된 세금계산서 승인번호입니다.");
        approvals.add(key);
      }
    }
    if (row.originalApprovalNumber !== undefined && (!textValue(row.originalApprovalNumber) || !approvalKey(String(row.originalApprovalNumber)))) add("original_approval_number", `${path}.originalApprovalNumber`, "당초 세금계산서 승인번호가 올바르지 않습니다.");
    if (row.requiredDocuments !== undefined && (!Array.isArray(row.requiredDocuments) || row.requiredDocuments.some(item => !textValue(item)) || new Set(row.requiredDocuments).size !== row.requiredDocuments.length)) add("invalid_checklist", `${path}.requiredDocuments`, "필수 증빙 종류가 올바르지 않습니다.");
    checkSource(row, path, "invoices");
  }
  for (const [index, row] of rows.bankAccounts.entries()) {
    const path = `bankAccounts[${index}]`;
    for (const field of ["name", "bankName"]) requireText(row, field, path);
    if (typeof row.accountNumber !== "string" || !/^\d{1,30}$/.test(row.accountNumber)) add("account_number", `${path}.accountNumber`, "계좌번호는 숫자 문자열로 입력해주세요.");
    if (typeof row.active !== "boolean") add("invalid_boolean", `${path}.active`, "계좌 활성 상태가 필요합니다.");
  }
  const bankReferences = new Set<string>();
  for (const [index, row] of rows.bankTransactions.entries()) {
    const path = `bankTransactions[${index}]`;
    requireDate(row, "date", path); requireMoney(row, "amount", path);
    if (row.amount === 0) add("zero_transaction", `${path}.amount`, "입출금 0원은 거래로 등록할 수 없습니다.");
    if (typeof row.counterparty !== "string") add("invalid_text", `${path}.counterparty`, "거래처는 문자열이어야 합니다.");
    if (typeof row.bankAccountId !== "string" || !maps.bankAccounts.has(row.bankAccountId)) add("reference", `${path}.bankAccountId`, "등록된 계좌를 선택해주세요.");
    if (row.bankReference !== undefined) {
      if (!textValue(row.bankReference)) add("bank_reference", `${path}.bankReference`, "은행 거래 식별값이 올바르지 않습니다.");
      else {
        const key = `${row.bankAccountId}\u0000${row.bankReference.trim()}`;
        if (bankReferences.has(key)) add("duplicate_bank_reference", `${path}.bankReference`, "같은 계좌의 은행 거래가 중복되었습니다.");
        bankReferences.add(key);
      }
    }
    checkSource(row, path, "bankTransactions");
  }
  const invoiceAllocated = new Map<string, number>(), transactionAllocated = new Map<string, number>();
  const pairs = new Set<string>();
  for (const [index, row] of rows.allocations.entries()) {
    const path = `allocations[${index}]`;
    const invoice = typeof row.invoiceId === "string" ? maps.invoices.get(row.invoiceId) : undefined;
    const transaction = typeof row.bankTransactionId === "string" ? maps.bankTransactions.get(row.bankTransactionId) : undefined;
    if (!invoice) add("reference", `${path}.invoiceId`, "배분할 계산서를 찾을 수 없습니다.");
    if (!transaction) add("reference", `${path}.bankTransactionId`, "배분할 입출금 거래를 찾을 수 없습니다.");
    if (!money(row.amount) || row.amount <= 0) { add("allocation_amount", `${path}.amount`, "배분 금액은 0원보다 큰 원 단위 정수여야 합니다."); continue; }
    if (invoice?.status === "canceled") add("canceled_allocation", `${path}.invoiceId`, "취소 계산서에는 입출금을 배분할 수 없습니다.");
    if (invoice && transaction && money(invoice.totalAmount) && money(transaction.amount) && direction(invoice.direction)) {
      const expectedSign = Math.sign(invoice.totalAmount) * (invoice.direction === "sale" ? 1 : -1);
      if (expectedSign !== Math.sign(transaction.amount)) add("payment_direction", path, "계산서와 입출금의 지급 방향이 맞지 않습니다.");
    }
    const pair = `${row.invoiceId}\u0000${row.bankTransactionId}`;
    if (pairs.has(pair)) add("duplicate_allocation", path, "같은 계산서와 거래의 배분은 한 행으로 합쳐주세요.");
    pairs.add(pair);
    for (const [map, id] of [[invoiceAllocated, row.invoiceId], [transactionAllocated, row.bankTransactionId]] as const) {
      if (typeof id !== "string") continue;
      const sum = (map.get(id) ?? 0) + row.amount;
      if (!Number.isSafeInteger(sum)) add("money_overflow", path, "배분 합계가 안전한 정수 범위를 벗어났습니다.");
      map.set(id, sum);
    }
  }
  const offsetAmounts = new Map<string, number>(), offsetPairs = new Set<string>();
  for (const [index, row] of rows.creditOffsets.entries()) {
    const path = `creditOffsets[${index}]`;
    const original = typeof row.invoiceId === "string" ? maps.invoices.get(row.invoiceId) : undefined;
    const credit = typeof row.creditInvoiceId === "string" ? maps.invoices.get(row.creditInvoiceId) : undefined;
    if (!original) add("reference", `${path}.invoiceId`, "상계할 원계산서를 찾을 수 없습니다.");
    if (!credit) add("reference", `${path}.creditInvoiceId`, "상계할 음수 수정계산서를 찾을 수 없습니다.");
    if (row.invoiceId === row.creditInvoiceId) add("offset_same_invoice", path, "같은 계산서끼리 상계할 수 없습니다.");
    if (!money(row.amount) || row.amount <= 0) { add("offset_amount", `${path}.amount`, "감액 상계 금액은 0원보다 큰 원 단위 정수여야 합니다."); continue; }
    if (original && (original.kind !== "invoice" || !money(original.totalAmount) || original.totalAmount <= 0)) add("offset_original", `${path}.invoiceId`, "상계 대상 원계산서는 양수 일반 계산서여야 합니다.");
    if (credit && (credit.kind !== "credit" || !money(credit.totalAmount) || credit.totalAmount >= 0)) add("offset_credit", `${path}.creditInvoiceId`, "감액 상계에는 음수 수정계산서를 연결해주세요.");
    if (original?.status === "canceled" || credit?.status === "canceled") add("canceled_offset", path, "취소된 계산서에는 감액 상계를 남길 수 없습니다.");
    if (original && credit) {
      if (original.direction !== credit.direction) add("offset_direction", path, "원계산서와 수정계산서의 매출·매입 구분이 다릅니다.");
      if (typeof original.counterparty === "string" && typeof credit.counterparty === "string" && counterpartyKey(original.counterparty) !== counterpartyKey(credit.counterparty)) add("offset_counterparty", path, "같은 거래처의 계산서끼리만 상계할 수 있습니다.");
    }
    const pair = `${row.invoiceId}\u0000${row.creditInvoiceId}`;
    if (offsetPairs.has(pair)) add("duplicate_credit_offset", path, "같은 원계산서와 수정계산서의 상계는 한 행으로 합쳐주세요.");
    offsetPairs.add(pair);
    for (const id of [row.invoiceId, row.creditInvoiceId]) {
      if (typeof id !== "string") continue;
      const sum = (offsetAmounts.get(id) ?? 0) + row.amount;
      if (!Number.isSafeInteger(sum)) add("money_overflow", path, "감액 상계 합계가 안전한 정수 범위를 벗어났습니다.");
      offsetAmounts.set(id, sum);
    }
  }
  for (const id of new Set([...invoiceAllocated.keys(), ...offsetAmounts.keys()])) {
    const total = maps.invoices.get(id)?.totalAmount;
    const allocated = (invoiceAllocated.get(id) ?? 0) + (offsetAmounts.get(id) ?? 0);
    if (!Number.isSafeInteger(allocated)) add("money_overflow", `invoices:${id}`, "입출금 배분과 감액 상계 합계가 안전한 정수 범위를 벗어났습니다.");
    if (money(total) && allocated > Math.abs(total)) add("invoice_overallocated", `invoices:${id}`, "입출금 배분과 감액 상계 합계가 계산서 총액보다 큽니다.");
  }
  for (const [id, allocated] of transactionAllocated) {
    const total = maps.bankTransactions.get(id)?.amount;
    if (money(total) && allocated > Math.abs(total)) add("transaction_overallocated", `bankTransactions:${id}`, "은행 거래액보다 많이 배분되었습니다.");
  }
  const entityMaps = { contract: maps.contracts, invoice: maps.invoices, bankTransaction: maps.bankTransactions, bankAccount: maps.bankAccounts };
  const attachmentPaths = new Set<string>();
  for (const [index, row] of rows.attachments.entries()) {
    const path = `attachments[${index}]`;
    for (const field of ["entityId", "documentType", "path", "fileName", "mimeType", "checksum"]) requireText(row, field, path);
    const validEntityType = typeof row.entityType === "string" && Object.hasOwn(entityMaps, row.entityType);
    if (!validEntityType || (row.status === "active" && !entityMaps[row.entityType as FinanceEntityType]?.has(String(row.entityId)))) add("reference", `${path}.entityId`, "증빙이 연결된 항목을 찾을 수 없습니다.");
    if (typeof row.path === "string") {
      if (attachmentPaths.has(row.path)) add("duplicate_attachment_path", `${path}.path`, "원본 파일 경로를 다른 버전에 재사용할 수 없습니다.");
      attachmentPaths.add(row.path);
      if (/^\/?[a-z]+:\/\//i.test(row.path) || row.path.split(/[\\/]/).includes("..") || row.path.startsWith("/")) add("attachment_path", `${path}.path`, "비공개 저장소의 상대 경로가 필요합니다.");
    }
    if (!money(row.size) || row.size <= 0) add("attachment_size", `${path}.size`, "파일 크기가 올바르지 않습니다.");
    if (!Number.isSafeInteger(row.version) || Number(row.version) < 1) add("attachment_version", `${path}.version`, "파일 버전은 1 이상이어야 합니다.");
    if (row.revision !== undefined && (!Number.isSafeInteger(row.revision) || Number(row.revision) < 1)) add("attachment_revision", `${path}.revision`, "파일 메타데이터 리비전은 1 이상이어야 합니다.");
    if (!["pending", "active", "trashed"].includes(String(row.status))) add("attachment_status", `${path}.status`, "파일 상태가 올바르지 않습니다.");
    if (typeof row.createdAt !== "string" || !Number.isFinite(Date.parse(row.createdAt))) add("attachment_date", `${path}.createdAt`, "파일 등록 시각이 올바르지 않습니다.");
    if (row.deletedAt !== undefined && row.deletedAt !== null && (typeof row.deletedAt !== "string" || !Number.isFinite(Date.parse(row.deletedAt)))) add("attachment_date", `${path}.deletedAt`, "파일 삭제 시각이 올바르지 않습니다.");
    if (row.previousAttachmentId !== undefined) {
      const previous = typeof row.previousAttachmentId === "string" ? maps.attachments.get(row.previousAttachmentId) : undefined;
      if (!previous || previous.entityId !== row.entityId || previous.entityType !== row.entityType || previous.documentType !== row.documentType || !money(previous.version) || !money(row.version) || row.version !== previous.version + 1 || previous.id === row.id) add("attachment_previous", `${path}.previousAttachmentId`, "이전 증빙 버전 연결이 올바르지 않습니다.");
    }
  }
  // Validate schedule references only after structural checks; never trust arbitrary runtime casts.
  if (issues.length === 0) {
    const data = value as unknown as FinanceData;
    // Use exact BigInt arithmetic before render helpers can encounter an unsafe
    // aggregate. The conservative whole-dataset limits also cover any year/month
    // selection, outstanding-balance KPIs, credits and forecast net differences.
    const maximum = BigInt(Number.MAX_SAFE_INTEGER);
    const absolute = (amount: number) => BigInt(amount < 0 ? -amount : amount);
    const sum = (amounts: bigint[]) => amounts.reduce((total, amount) => total + amount, 0n);
    const invoiceExposure = sum(data.invoices.map(item => absolute(item.totalAmount)));
    const bankExposure = sum(data.bankTransactions.map(item => absolute(item.amount)));
    const contractExposure = sum(data.contracts.map(item => BigInt(item.totalAmount)));
    const issued = data.invoices.filter(item => item.status === "issued");
    const expectedExposure = sum(data.contracts.filter(item => item.status === "active").map(item => {
      if (item.recurrence) return BigInt(item.recurrence.amount) * BigInt(Math.ceil(12 / item.recurrence.intervalMonths));
      if (item.schedule?.length) return sum(item.schedule.map(payment => BigInt(payment.amount)));
      return item.expectedDate ? BigInt(item.totalAmount) : 0n;
    }));
    // A linked credit can increase the remaining expected occurrence amount;
    // reserve its absolute value once more in addition to signed issued totals.
    const forecastExposure = sum(issued.map(item => absolute(item.totalAmount))) + sum(issued.filter(item => item.kind === "credit").map(item => absolute(item.totalAmount))) + expectedExposure;
    if (invoiceExposure > maximum) add("aggregate_invoice_money", "invoices", "전체 계산서 금액의 절댓값 합계가 안전한 원 단위 정수 범위를 벗어났습니다.");
    if (bankExposure > maximum) add("aggregate_bank_money", "bankTransactions", "전체 입출금 금액의 절댓값 합계가 안전한 원 단위 정수 범위를 벗어났습니다.");
    if (contractExposure > maximum) add("aggregate_contract_money", "contracts", "전체 계약 총액 합계가 안전한 원 단위 정수 범위를 벗어났습니다.");
    if (forecastExposure > maximum) add("aggregate_forecast_money", "contracts", "발행액과 예상액의 집계 범위가 안전한 원 단위 정수 상한을 벗어났습니다. 금액과 반복 청구 설정을 확인해주세요.");
    for (const invoice of data.invoices) if (invoice.scheduleKey && invoice.contractId) {
      const contract = data.contracts.find(item => item.id === invoice.contractId)!;
      const year = Number(invoice.scheduleKey.match(/:recurring:(\d{4})-\d{2}$/)?.[1] ?? invoice.issueDate.slice(0, 4));
      const occurrences = contractOccurrences(contract, Math.max(1900, Math.min(2199, year)));
      if (!occurrences.some(item => item.key === invoice.scheduleKey)) add("schedule_reference", `invoices:${invoice.id}.scheduleKey`, "계약에 없는 예정 청구 식별값입니다.");
    }
  }
  return { valid: issues.length === 0, issues };
}
export function assertValidFinanceData(value: unknown): asserts value is FinanceData {
  const result = validateFinanceData(value);
  if (!result.valid) throw new Error(result.issues.map(issue => `${issue.path}: ${issue.message}`).join("\n"));
}
export function invoiceBalance(data: FinanceData, invoiceId: string): FinanceInvoiceBalance {
  const invoice = data.invoices.find(item => item.id === invoiceId);
  if (!invoice) throw new Error("계산서를 찾을 수 없습니다.");
  if (!money(invoice.totalAmount)) throw new Error("계산서 금액이 올바르지 않습니다.");
  const cashAmounts = data.allocations.filter(item => item.invoiceId === invoiceId).map(item => item.amount);
  const creditAmounts = (data.creditOffsets ?? []).filter(item => item.invoiceId === invoiceId || item.creditInvoiceId === invoiceId).map(item => item.amount);
  if ([...cashAmounts, ...creditAmounts].some(amount => !money(amount) || amount <= 0)) throw new Error("입출금 배분과 감액 상계는 양수 금액이어야 합니다.");
  const cashAllocatedAmount = checkedSum(cashAmounts), creditOffsetAmount = checkedSum(creditAmounts);
  const allocatedAmount = checkedSum([cashAllocatedAmount, creditOffsetAmount]);
  if (allocatedAmount < 0 || allocatedAmount > Math.abs(invoice.totalAmount)) throw new Error("계산서 배분 금액이 올바르지 않습니다.");
  if (invoice.status === "canceled" && allocatedAmount !== 0) throw new Error("취소 계산서에 입출금 배분 또는 감액 상계가 남아 있습니다.");
  const remaining = Math.abs(invoice.totalAmount) - allocatedAmount;
  const outstandingAmount = invoice.status === "canceled" ? 0 : remaining === 0 ? 0 : remaining * Math.sign(invoice.totalAmount);
  const status: FinanceInvoiceStatus = invoice.status === "canceled" ? "canceled" : remaining === 0 ? "paid" : allocatedAmount === 0 ? "unpaid" : "partial";
  return { totalAmount: invoice.totalAmount, allocatedAmount, cashAllocatedAmount, creditOffsetAmount, outstandingAmount, status };
}
export function invoiceStatus(data: FinanceData, invoiceId: string): FinanceInvoiceStatus { return invoiceBalance(data, invoiceId).status; }
export function bankTransactionRemaining(data: FinanceData, bankTransactionId: string): number {
  const transaction = data.bankTransactions.find(item => item.id === bankTransactionId);
  if (!transaction || !money(transaction.amount)) throw new Error("입출금 거래를 찾을 수 없습니다.");
  const allocated = checkedSum(data.allocations.filter(item => item.bankTransactionId === bankTransactionId).map(item => item.amount));
  if (allocated < 0 || allocated > Math.abs(transaction.amount)) throw new Error("은행 거래 배분 금액이 올바르지 않습니다.");
  const remaining = Math.abs(transaction.amount) - allocated;
  return remaining === 0 ? 0 : remaining * Math.sign(transaction.amount);
}
/** Suggestions only: no IDs, allocations, approvals, or writes are generated. Ambiguous pairs are omitted. */
export function matchSuggestions(data: FinanceData, options: { withinDays?: number } = {}): FinanceMatchSuggestion[] {
  assertValidFinanceData(data);
  const days = options.withinDays ?? 90;
  if (!Number.isInteger(days) || days < 0 || days > 366) throw new Error("후보 검색 기간이 올바르지 않습니다.");
  const candidates: FinanceMatchSuggestion[] = [];
  for (const invoice of data.invoices) {
    const balance = invoiceBalance(data, invoice.id);
    if (balance.status === "canceled" || balance.outstandingAmount === 0 || !counterpartyKey(invoice.counterparty)) continue;
    const sign = Math.sign(invoice.totalAmount) * (invoice.direction === "sale" ? 1 : -1);
    for (const transaction of data.bankTransactions) {
      if (Math.sign(transaction.amount) !== sign || counterpartyKey(transaction.counterparty) !== counterpartyKey(invoice.counterparty)) continue;
      const remaining = bankTransactionRemaining(data, transaction.id);
      const elapsed = (Date.parse(`${transaction.date}T00:00:00Z`) - Date.parse(`${invoice.issueDate}T00:00:00Z`)) / 86_400_000;
      if (Math.abs(remaining) !== Math.abs(balance.outstandingAmount) || elapsed < 0 || elapsed > days) continue;
      candidates.push({ invoiceId: invoice.id, bankTransactionId: transaction.id, amount: Math.abs(remaining), confidence: "exact", reasons: ["거래처 일치", "미배분 잔액 일치", "입출금 방향 일치", "발행 후 기간 내 거래"] });
    }
  }
  return candidates.filter(candidate => candidates.filter(item => item.invoiceId === candidate.invoiceId).length === 1 && candidates.filter(item => item.bankTransactionId === candidate.bankTransactionId).length === 1);
}
/** Explicit original-approval evidence only. Suggestions never mutate balances or create offsets. */
export function creditOffsetSuggestions(data: FinanceData): FinanceCreditOffsetSuggestion[] {
  assertValidFinanceData(data);
  const suggestions: FinanceCreditOffsetSuggestion[] = [];
  for (const credit of data.invoices.filter(item => item.status === "issued" && item.kind === "credit" && item.totalAmount < 0 && item.originalApprovalNumber)) {
    const originals = data.invoices.filter(item => item.status === "issued" && item.kind === "invoice" && item.totalAmount > 0 && item.approvalNumber && approvalKey(item.approvalNumber) === approvalKey(credit.originalApprovalNumber!));
    if (originals.length !== 1) continue;
    const original = originals[0];
    if (original.direction !== credit.direction || counterpartyKey(original.counterparty) !== counterpartyKey(credit.counterparty)) continue;
    const amount = Math.min(Math.abs(invoiceBalance(data, original.id).outstandingAmount), Math.abs(invoiceBalance(data, credit.id).outstandingAmount));
    if (amount <= 0 || (data.creditOffsets ?? []).some(item => item.invoiceId === original.id && item.creditInvoiceId === credit.id)) continue;
    suggestions.push({ invoiceId: original.id, creditInvoiceId: credit.id, amount, confidence: "exact", reasons: ["당초 승인번호 일치", "거래처 일치", "매출·매입 구분 일치", "미결제 잔액 범위 내 감액"] });
  }
  return suggestions;
}
export function evidenceChecklist(data: FinanceData, entityType: FinanceEntityType, entityId: string, requiredDocuments?: string[]): FinanceEvidenceChecklistItem[] {
  const entity = entityType === "contract" ? data.contracts.find(item => item.id === entityId) : entityType === "invoice" ? data.invoices.find(item => item.id === entityId) : undefined;
  const requirements = requiredDocuments ?? (entity && "requiredDocuments" in entity ? entity.requiredDocuments : undefined);
  return [...new Set(requirements ?? [])].map(documentType => {
    const attachments = data.attachments.filter(item => item.entityType === entityType && item.entityId === entityId && item.documentType === documentType && item.status === "active" && !item.deletedAt).sort((a, b) => b.version - a.version);
    return { documentType, present: attachments.length > 0, attachments };
  });
}
interface Occurrence { key: string; dueDate: string; amount: number }
export function contractScheduleKey(contractId: string, month: string): string { return `${contractId}:recurring:${month}`; }
function contractOccurrences(contract: FinanceContract, throughYear: number): Occurrence[] {
  if (contract.schedule?.length) return contract.schedule.map(item => ({ key: `${contract.id}:scheduled:${item.id}`, dueDate: item.dueDate, amount: item.amount }));
  if (!contract.recurrence) return contract.expectedDate ? [{ key: `${contract.id}:once`, dueDate: contract.expectedDate, amount: contract.totalAmount }] : [];
  const recurrence = contract.recurrence;
  const start = recurrence.startMonth ?? contract.startDate.slice(0, 7);
  const end = recurrence.endMonth ?? contract.endDate?.slice(0, 7) ?? `${throughYear}-12`;
  const results: Occurrence[] = [];
  for (let month = monthNumber(start); month <= Math.min(monthNumber(end), monthNumber(`${throughYear}-12`)); month += recurrence.intervalMonths) {
    const value = monthString(month), dueDate = monthDate(value, recurrence.dayOfMonth);
    if (dueDate < contract.startDate || (contract.endDate && dueDate > contract.endDate)) continue;
    results.push({ key: contractScheduleKey(contract.id, value), dueDate, amount: recurrence.amount });
  }
  return results;
}
/** Invoice-year forecast, not bank cashflow or an accounting/legally recognized revenue statement. */
export function computeForecast(data: FinanceData, year: number, options: { asOfDate?: string; now?: Date } = {}): FinanceForecast {
  assertValidFinanceData(data);
  if (!Number.isInteger(year) || year < 1900 || year > 2199) throw new Error("예측 연도가 올바르지 않습니다.");
  const asOfDate = options.asOfDate ?? financeToday(options.now);
  if (!isFinanceDate(asOfDate)) throw new Error("예측 기준일이 올바르지 않습니다.");
  const issues: FinanceValidationIssue[] = [], items: FinanceForecastItem[] = [];
  const activeInvoices = data.invoices.filter(item => item.status === "issued");
  for (const invoice of activeInvoices) if (Number(invoice.issueDate.slice(0, 4)) === year) items.push({ key: `invoice:${invoice.id}`, invoiceId: invoice.id, contractId: invoice.contractId, direction: invoice.direction, date: invoice.issueDate, amount: invoice.totalAmount, kind: "issued" });
  for (const contract of data.contracts.filter(item => item.status === "active")) {
    const occurrences = contractOccurrences(contract, year);
    const billed = new Map<string, number[]>();
    let ambiguous = false;
    for (const invoice of activeInvoices.filter(item => item.contractId === contract.id)) {
      let key = invoice.scheduleKey;
      if (!key) {
        const sameMonth = occurrences.filter(item => item.dueDate.slice(0, 7) === invoice.issueDate.slice(0, 7));
        if (occurrences.length === 1) key = occurrences[0].key;
        else if (sameMonth.length === 1) key = sameMonth[0].key;
        else if (Number(invoice.issueDate.slice(0, 4)) <= year) ambiguous = true;
      }
      if (key) billed.set(key, [...(billed.get(key) ?? []), invoice.totalAmount]);
    }
    if (ambiguous) {
      issues.push({ code: "forecast_unlinked_invoice", path: `contracts:${contract.id}`, message: `${contract.name}: 예정 청구와 연결되지 않은 계산서가 있어 중복 예측을 제외했습니다.` });
      continue;
    }
    for (const occurrence of occurrences) {
      if (Number(occurrence.dueDate.slice(0, 4)) !== year || occurrence.dueDate < asOfDate) continue;
      const invoiced = checkedSum(billed.get(occurrence.key) ?? []);
      const remaining = occurrence.amount - invoiced;
      if (!Number.isSafeInteger(remaining)) throw new Error("예측 금액이 안전한 정수 범위를 벗어났습니다.");
      if (remaining <= 0) continue;
      items.push({ key: occurrence.key, contractId: contract.id, direction: contract.direction, date: occurrence.dueDate, amount: remaining, kind: "expected" });
    }
  }
  const months: FinanceForecastMonth[] = Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${pad(index + 1)}`;
    const rows = items.filter(item => item.date.slice(0, 7) === month);
    const sum = (side: FinanceDirection, kind: "issued" | "expected") => checkedSum(rows.filter(item => item.direction === side && item.kind === kind).map(item => item.amount));
    const salesIssued = sum("sale", "issued"), purchaseIssued = sum("purchase", "issued"), salesExpected = sum("sale", "expected"), purchaseExpected = sum("purchase", "expected");
    const salesTotal = checkedSum([salesIssued, salesExpected]), purchaseTotal = checkedSum([purchaseIssued, purchaseExpected]);
    return { month, salesIssued, purchaseIssued, salesExpected, purchaseExpected, salesTotal, purchaseTotal, net: checkedSum([salesTotal, -purchaseTotal]) };
  });
  const sum = (key: "salesIssued" | "purchaseIssued" | "salesExpected" | "purchaseExpected" | "salesTotal" | "purchaseTotal" | "net") => checkedSum(months.map(item => item[key]));
  return { year, asOfDate, months, items, salesIssued: sum("salesIssued"), purchaseIssued: sum("purchaseIssued"), salesExpected: sum("salesExpected"), purchaseExpected: sum("purchaseExpected"), salesTotal: sum("salesTotal"), purchaseTotal: sum("purchaseTotal"), net: sum("net"), issues };
}
