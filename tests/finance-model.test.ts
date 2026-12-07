import assert from "node:assert/strict";
import test from "node:test";
import {
  assertValidFinanceData, bankTransactionRemaining, computeForecast, contractScheduleKey, creditOffsetSuggestions,
  emptyFinanceData, evidenceChecklist, financeToday, invoiceBalance, invoiceStatus,
  isFinanceDate, matchSuggestions, validateFinanceData,
} from "../app/finance/model.ts";
import type { FinanceAttachment, FinanceContract, FinanceData, FinanceInvoice } from "../app/finance/model.ts";

const invoice = (id: string, amount = 110, extra: Partial<FinanceInvoice> = {}): FinanceInvoice => ({
  id, direction: "sale", counterparty: "세이프 고객사", itemName: "용역", issueDate: "2026-01-10",
  supplyAmount: amount, vatAmount: 0, totalAmount: amount, kind: amount < 0 ? "credit" : "invoice", status: "issued", ...extra,
});
const contract = (extra: Partial<FinanceContract> = {}): FinanceContract => ({
  id: "contract", name: "월간 용역", direction: "sale", counterparty: "세이프 고객사", startDate: "2026-01-01",
  endDate: "2026-12-31", totalAmount: 1320, requiredDocuments: ["contract", "scope"], status: "active", ...extra,
});
const base = (): FinanceData => ({ ...emptyFinanceData(), bankAccounts: [{ id: "bank", name: "주거래", bankName: "은행", accountNumber: "0012345", active: true }] });
const attachment = (extra: Partial<FinanceAttachment> = {}): FinanceAttachment => ({
  id: "attachment", entityType: "contract", entityId: "contract", documentType: "contract", path: "contracts/contract/file-1.pdf",
  fileName: "계약.pdf", mimeType: "application/pdf", size: 100, checksum: "a".repeat(64), version: 1, status: "active", createdAt: "2026-01-01T00:00:00Z", ...extra,
});
const codes = (value: unknown) => validateFinanceData(value).issues.map(item => item.code);

test("empty finance is isolated, valid, and contains no fabricated transactions", () => {
  assertValidFinanceData(emptyFinanceData());
  const first = emptyFinanceData(), second = emptyFinanceData();
  first.contracts.push(contract());
  assert.equal(second.contracts.length, 0);
  assert.deepEqual(codes(null), ["invalid_data"]);
  assert.ok(codes({ schemaVersion: 2 }).includes("schema_version"));
});

test("KST current date is injectable and actual calendar dates are required", () => {
  assert.equal(financeToday(new Date("2026-12-31T15:00:00Z")), "2027-01-01");
  assert.equal(financeToday(new Date("2026-01-01T14:59:59Z")), "2026-01-01");
  assert.equal(isFinanceDate("2024-02-29"), true);
  for (const date of ["2026-02-29", "2026-13-01", "2026-01-32", "26-01-01", "2026-1-1"]) assert.equal(isFinanceDate(date), false);
  assert.throws(() => financeToday(new Date("invalid")));
});

test("one invoice can be split across bank transactions and one transaction across invoices", () => {
  const data = base();
  data.invoices = [invoice("a", 110), invoice("b", 90)];
  data.bankTransactions = [
    { id: "one", bankAccountId: "bank", date: "2026-01-20", amount: 150, counterparty: "세이프 고객사" },
    { id: "two", bankAccountId: "bank", date: "2026-02-01", amount: 50, counterparty: "세이프 고객사" },
  ];
  data.allocations = [
    { id: "x", invoiceId: "a", bankTransactionId: "one", amount: 100 },
    { id: "y", invoiceId: "b", bankTransactionId: "one", amount: 50 },
    { id: "z", invoiceId: "a", bankTransactionId: "two", amount: 10 },
    { id: "q", invoiceId: "b", bankTransactionId: "two", amount: 40 },
  ];
  assertValidFinanceData(data);
  assert.deepEqual(invoiceBalance(data, "a"), { totalAmount: 110, allocatedAmount: 110, cashAllocatedAmount: 110, creditOffsetAmount: 0, outstandingAmount: 0, status: "paid" });
  assert.equal(invoiceStatus(data, "b"), "paid");
  assert.equal(bankTransactionRemaining(data, "one"), 0);
  data.allocations.pop();
  assert.equal(invoiceStatus(data, "b"), "partial");
  assert.equal(invoiceBalance(data, "b").outstandingAmount, 40);
  assert.equal(bankTransactionRemaining(data, "two"), 40);
});

test("manual entry rejects NaN, infinity, decimals, unsafe integers and inconsistent totals", () => {
  for (const amount of [NaN, Infinity, -Infinity, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
    const data = base(); data.invoices = [invoice("bad", amount)];
    assert.ok(codes(data).includes("invalid_money"), String(amount));
    assert.throws(() => assertValidFinanceData(data));
  }
  const data = base(); data.invoices = [invoice("bad", 110, { supplyAmount: 100, vatAmount: 20 })];
  assert.ok(codes(data).includes("invoice_total"));
});

test("negative credit invoice preserves its sign and settles through opposite direction refund", () => {
  const data = base();
  data.invoices = [invoice("refund", -110)];
  data.bankTransactions = [{ id: "out", bankAccountId: "bank", date: "2026-01-20", amount: -110, counterparty: "세이프 고객사" }];
  data.allocations = [{ id: "refund-allocation", invoiceId: "refund", bankTransactionId: "out", amount: 60 }];
  assertValidFinanceData(data);
  assert.deepEqual(invoiceBalance(data, "refund"), { totalAmount: -110, allocatedAmount: 60, cashAllocatedAmount: 60, creditOffsetAmount: 0, outstandingAmount: -50, status: "partial" });
  assert.equal(bankTransactionRemaining(data, "out"), -50);
  data.allocations[0].amount = 110;
  assert.equal(bankTransactionRemaining(data, "out"), 0);
  data.bankTransactions[0].amount = 110;
  assert.ok(codes(data).includes("payment_direction"));
});

test("purchase refund is incoming and ordinary purchase settlement is outgoing", () => {
  const data = base(); data.invoices = [invoice("purchase", 110, { direction: "purchase" })];
  data.bankTransactions = [{ id: "out", bankAccountId: "bank", date: "2026-01-20", amount: -110, counterparty: "세이프 고객사" }];
  data.allocations = [{ id: "x", invoiceId: "purchase", bankTransactionId: "out", amount: 110 }];
  assertValidFinanceData(data);
  data.invoices[0] = invoice("purchase", -110, { direction: "purchase" }); data.bankTransactions[0].amount = 110;
  assertValidFinanceData(data);
});

test("invalid references, direction changes and nonpositive/overlapping allocations are blocked", () => {
  const data = base(); data.contracts = [contract()];
  data.invoices = [invoice("a", 100, { contractId: "contract" })];
  data.bankTransactions = [{ id: "bank-row", bankAccountId: "bank", date: "2026-01-20", amount: 100, counterparty: "세이프 고객사" }];
  data.allocations = [{ id: "x", invoiceId: "a", bankTransactionId: "bank-row", amount: 101 }];
  assert.ok(codes(data).includes("invoice_overallocated"));
  assert.ok(codes(data).includes("transaction_overallocated"));
  for (const amount of [0, -1, NaN, 0.1]) { data.allocations[0].amount = amount; assert.ok(codes(data).includes("allocation_amount")); }
  data.allocations[0].amount = 50;
  data.allocations.push({ ...data.allocations[0], id: "second" });
  assert.ok(codes(data).includes("duplicate_allocation"));
  data.allocations.pop(); data.allocations[0].invoiceId = "missing";
  assert.ok(codes(data).includes("reference"));
  data.allocations = []; data.invoices[0].direction = "purchase";
  assert.ok(codes(data).includes("contract_direction"));
});

test("canceled invoices remain stored but cannot retain allocations or affect forecast", () => {
  const data = base(); data.invoices = [invoice("cancel", 110, { status: "canceled" })];
  assert.equal(invoiceStatus(data, "cancel"), "canceled");
  assert.equal(invoiceBalance(data, "cancel").totalAmount, 110);
  assert.equal(invoiceBalance(data, "cancel").outstandingAmount, 0);
  assert.equal(computeForecast(data, 2026, { asOfDate: "2026-01-01" }).salesTotal, 0);
  data.bankTransactions = [{ id: "one", bankAccountId: "bank", date: "2026-01-20", amount: 110, counterparty: "세이프 고객사" }];
  data.allocations = [{ id: "bad", invoiceId: "cancel", bankTransactionId: "one", amount: 110 }];
  assert.ok(codes(data).includes("canceled_allocation"));
  assert.throws(() => invoiceBalance(data, "cancel"));
});

test("approval numbers, source rows, bank references and entity IDs prevent duplicate imports", () => {
  const data = base();
  data.invoices = [invoice("a", 100, { approvalNumber: "ABC-123", source: { fingerprint: "file-row-2", rowNumber: 2 } }), invoice("b", 100, { approvalNumber: " ABC 123 ", source: { fingerprint: "file-row-2", rowNumber: 2 } })];
  assert.ok(codes(data).includes("duplicate_approval")); assert.ok(codes(data).includes("duplicate_source"));
  data.invoices[1].id = "a"; assert.ok(codes(data).includes("duplicate_id"));
  data.invoices = [];
  data.bankTransactions = [
    { id: "a", bankAccountId: "bank", date: "2026-01-20", amount: 100, counterparty: "", bankReference: "ref" },
    { id: "b", bankAccountId: "bank", date: "2026-01-20", amount: 100, counterparty: "", bankReference: "ref" },
  ];
  assert.ok(codes(data).includes("duplicate_bank_reference"));
});

test("correcting invoice preserves original approval without misclassifying it as a duplicate", () => {
  const data = base();
  data.invoices = [invoice("first", 100, { approvalNumber: "20260101-AAA" }), invoice("credit", -10, { approvalNumber: "20260201-BBB", originalApprovalNumber: "20260101-AAA" })];
  assertValidFinanceData(data);
  data.invoices[1].originalApprovalNumber = " ";
  assert.ok(codes(data).includes("original_approval_number"));
});

test("older snapshots omit creditOffsets safely, but null/non-array offsets are invalid", () => {
  const old = base(); delete old.creditOffsets;
  assertValidFinanceData(old);
  assert.deepEqual(emptyFinanceData().creditOffsets, []);
  assert.ok(codes({ ...old, creditOffsets: null }).includes("invalid_collection"));
});

test("an unpaid original and full credit offset to zero without inventing bank cashflow", () => {
  const data = base();
  data.invoices = [invoice("original", 110_000, { approvalNumber: "A-001" }), invoice("credit", -110_000, { approvalNumber: "A-002", originalApprovalNumber: "A001" })];
  const before = JSON.stringify(data), candidates = creditOffsetSuggestions(data);
  assert.equal(JSON.stringify(data), before);
  assert.equal(candidates.length, 1); assert.equal(candidates[0].amount, 110_000);
  data.creditOffsets = [{ id: "offset", invoiceId: "original", creditInvoiceId: "credit", amount: 110_000 }];
  assertValidFinanceData(data);
  for (const id of ["original", "credit"]) {
    assert.equal(invoiceBalance(data, id).outstandingAmount, 0);
    assert.equal(invoiceBalance(data, id).status, "paid");
    assert.equal(invoiceBalance(data, id).cashAllocatedAmount, 0);
    assert.equal(invoiceBalance(data, id).creditOffsetAmount, 110_000);
  }
  assert.deepEqual(data.bankTransactions, []);
  assert.deepEqual(creditOffsetSuggestions(data), []);
  assert.equal(computeForecast(data, 2026, { asOfDate: "2026-01-01" }).salesIssued, 0);
});

test("partial payment plus credit offsets only unpaid portion and leaves the real refund", () => {
  const data = base();
  data.invoices = [invoice("original", 110_000, { approvalNumber: "A" }), invoice("credit", -110_000, { originalApprovalNumber: "A" })];
  data.bankTransactions = [{ id: "received", bankAccountId: "bank", date: "2026-01-20", amount: 33_000, counterparty: "세이프 고객사" }];
  data.allocations = [{ id: "paid", invoiceId: "original", bankTransactionId: "received", amount: 33_000 }];
  assert.equal(creditOffsetSuggestions(data)[0].amount, 77_000);
  data.creditOffsets = [{ id: "offset", invoiceId: "original", creditInvoiceId: "credit", amount: 77_000 }];
  assertValidFinanceData(data);
  assert.deepEqual(invoiceBalance(data, "original"), { totalAmount: 110_000, allocatedAmount: 110_000, cashAllocatedAmount: 33_000, creditOffsetAmount: 77_000, outstandingAmount: 0, status: "paid" });
  assert.equal(invoiceBalance(data, "credit").outstandingAmount, -33_000);
  assert.equal(bankTransactionRemaining(data, "received"), 0);
  data.bankTransactions.push({ id: "refunded", bankAccountId: "bank", date: "2026-01-21", amount: -33_000, counterparty: "세이프 고객사" });
  data.allocations.push({ id: "refund", invoiceId: "credit", bankTransactionId: "refunded", amount: 33_000 });
  assertValidFinanceData(data);
  assert.equal(invoiceBalance(data, "credit").outstandingAmount, 0);
  assert.equal(invoiceBalance(data, "credit").cashAllocatedAmount, 33_000);
  assert.equal(bankTransactionRemaining(data, "refunded"), 0);
});

test("fully paid original cannot be offset and the negative credit remains an actual refund", () => {
  const data = base();
  data.invoices = [invoice("original", 110_000, { approvalNumber: "A" }), invoice("credit", -110_000, { originalApprovalNumber: "A" })];
  data.bankTransactions = [{ id: "received", bankAccountId: "bank", date: "2026-01-20", amount: 110_000, counterparty: "세이프 고객사" }];
  data.allocations = [{ id: "paid", invoiceId: "original", bankTransactionId: "received", amount: 110_000 }];
  assertValidFinanceData(data);
  assert.deepEqual(creditOffsetSuggestions(data), []);
  assert.equal(invoiceBalance(data, "credit").outstandingAmount, -110_000);
  data.creditOffsets = [{ id: "bad", invoiceId: "original", creditInvoiceId: "credit", amount: 1 }];
  assert.ok(codes(data).includes("invoice_overallocated"));
});

test("existing refund payment reduces the credit offset capacity dynamically", () => {
  const data = base();
  data.invoices = [invoice("original", 100, { approvalNumber: "A" }), invoice("credit", -100, { originalApprovalNumber: "A" })];
  data.bankTransactions = [{ id: "refund", bankAccountId: "bank", date: "2026-01-20", amount: -20, counterparty: "세이프 고객사" }];
  data.allocations = [{ id: "refunded", invoiceId: "credit", bankTransactionId: "refund", amount: 20 }];
  assert.equal(creditOffsetSuggestions(data)[0].amount, 80);
  data.creditOffsets = [{ id: "offset", invoiceId: "original", creditInvoiceId: "credit", amount: 80 }];
  assertValidFinanceData(data);
  assert.equal(invoiceBalance(data, "original").outstandingAmount, 20);
  assert.equal(invoiceBalance(data, "credit").outstandingAmount, 0);
  data.creditOffsets[0].amount = 81;
  assert.ok(codes(data).includes("invoice_overallocated"));
});

test("multiple credits and originals can be offset without exceeding either side", () => {
  const data = base();
  data.invoices = [invoice("a", 100), invoice("b", 50), invoice("c", -120), invoice("d", -20)];
  data.creditOffsets = [
    { id: "one", invoiceId: "a", creditInvoiceId: "c", amount: 80 },
    { id: "two", invoiceId: "b", creditInvoiceId: "c", amount: 40 },
    { id: "three", invoiceId: "a", creditInvoiceId: "d", amount: 20 },
  ];
  assertValidFinanceData(data);
  assert.equal(invoiceBalance(data, "a").outstandingAmount, 0);
  assert.equal(invoiceBalance(data, "b").outstandingAmount, 10);
  assert.equal(invoiceBalance(data, "c").outstandingAmount, 0);
  assert.equal(invoiceBalance(data, "d").outstandingAmount, 0);
  data.creditOffsets.push({ id: "four", invoiceId: "b", creditInvoiceId: "d", amount: 1 });
  assert.ok(codes(data).includes("invoice_overallocated"));
});

test("credit offsets reject invalid amount, duplicate pair, wrong type, direction, party and cancellation", () => {
  const valid = base(); valid.invoices = [invoice("normal", 100), invoice("credit", -100)];
  valid.creditOffsets = [{ id: "offset", invoiceId: "normal", creditInvoiceId: "credit", amount: 50 }];
  for (const amount of [0, -1, NaN, Infinity, 0.5]) {
    const data = structuredClone(valid); data.creditOffsets![0].amount = amount;
    assert.ok(codes(data).includes("offset_amount"));
  }
  const pair = structuredClone(valid); pair.creditOffsets!.push({ ...pair.creditOffsets![0], id: "another" });
  assert.ok(codes(pair).includes("duplicate_credit_offset"));
  const wrongKind = structuredClone(valid); wrongKind.creditOffsets![0].invoiceId = "credit";
  assert.ok(codes(wrongKind).includes("offset_original")); assert.ok(codes(wrongKind).includes("offset_same_invoice"));
  const wrongCredit = structuredClone(valid); wrongCredit.creditOffsets![0].creditInvoiceId = "normal";
  assert.ok(codes(wrongCredit).includes("offset_credit"));
  const opposite = structuredClone(valid); opposite.invoices[1].direction = "purchase";
  assert.ok(codes(opposite).includes("offset_direction"));
  const party = structuredClone(valid); party.invoices[1].counterparty = "다른 회사";
  assert.ok(codes(party).includes("offset_counterparty"));
  const canceled = structuredClone(valid); canceled.invoices[1].status = "canceled";
  assert.ok(codes(canceled).includes("canceled_offset")); assert.throws(() => invoiceBalance(canceled, "credit"));
  const absent = structuredClone(valid); absent.creditOffsets![0].creditInvoiceId = "missing";
  assert.ok(codes(absent).includes("reference"));
});

test("offset suggestions require exact original approval and same normalized party/direction, never fuzzy matching", () => {
  const data = base();
  data.invoices = [invoice("original", 100, { counterparty: "ＡＣＭＥ 주식 회사", approvalNumber: "ABC-123" }), invoice("credit", -40, { counterparty: "acme주식회사", originalApprovalNumber: " abc 123 " })];
  assert.equal(creditOffsetSuggestions(data).length, 1);
  data.invoices[1].originalApprovalNumber = undefined; assert.deepEqual(creditOffsetSuggestions(data), []);
  data.invoices[1].originalApprovalNumber = "ABC-124"; assert.deepEqual(creditOffsetSuggestions(data), []);
  data.invoices[1].originalApprovalNumber = "ABC-123"; data.invoices[1].counterparty = "ACME 다른회사"; assert.deepEqual(creditOffsetSuggestions(data), []);
  data.invoices[1].counterparty = "acme주식회사"; data.invoices[1].direction = "purchase"; assert.deepEqual(creditOffsetSuggestions(data), []);
  data.invoices[1].direction = "sale"; data.invoices[0].status = "canceled"; assert.deepEqual(creditOffsetSuggestions(data), []);
});

test("offsets do not change bank balance or signed document forecast and prevent duplicate cash suggestions", () => {
  const data = base(); data.invoices = [invoice("original", 110), invoice("credit", -110)];
  data.bankTransactions = [{ id: "bank-row", bankAccountId: "bank", date: "2026-01-20", amount: 110, counterparty: "세이프 고객사" }];
  const before = computeForecast(data, 2026, { asOfDate: "2026-01-01" }).salesIssued;
  assert.equal(matchSuggestions(data).length, 1);
  data.creditOffsets = [{ id: "offset", invoiceId: "original", creditInvoiceId: "credit", amount: 110 }];
  assert.equal(bankTransactionRemaining(data, "bank-row"), 110);
  assert.equal(computeForecast(data, 2026, { asOfDate: "2026-01-01" }).salesIssued, before);
  assert.deepEqual(matchSuggestions(data), []);
});

test("matching is a pure unique-candidate suggestion, never an auto-allocation", () => {
  const data = base(); data.invoices = [invoice("a")];
  data.bankTransactions = [{ id: "one", bankAccountId: "bank", date: "2026-01-20", amount: 110, counterparty: "세이프 고객사" }];
  const before = JSON.stringify(data);
  assert.equal(matchSuggestions(data).length, 1); assert.equal(JSON.stringify(data), before);
  data.bankTransactions.push({ ...data.bankTransactions[0], id: "two" });
  assert.deepEqual(matchSuggestions(data), []);
  data.bankTransactions.pop(); data.invoices.push(invoice("b")); assert.deepEqual(matchSuggestions(data), []);
  data.invoices.pop(); data.bankTransactions[0].date = "2026-01-01"; assert.deepEqual(matchSuggestions(data), []);
  data.bankTransactions[0].date = "2026-01-20"; data.bankTransactions[0].counterparty = "다른 회사"; assert.deepEqual(matchSuggestions(data), []);
});

test("required evidence counts only active nontrashed files and maintains file versions", () => {
  const data = base(); data.contracts = [contract()]; data.attachments = [attachment()];
  assertValidFinanceData(data);
  assert.deepEqual(evidenceChecklist(data, "contract", "contract").map(item => [item.documentType, item.present]), [["contract", true], ["scope", false]]);
  data.attachments[0].status = "pending"; assert.equal(evidenceChecklist(data, "contract", "contract")[0].present, false);
  data.attachments[0].status = "trashed"; data.attachments[0].deletedAt = "2026-02-01T00:00:00Z";
  data.attachments.push(attachment({ id: "v2", version: 2, path: "contracts/contract/file-2.pdf", previousAttachmentId: "attachment", revision: 1 }));
  assertValidFinanceData(data);
  assert.equal(evidenceChecklist(data, "contract", "contract")[0].attachments[0].id, "v2");
  data.attachments[1].path = data.attachments[0].path; assert.ok(codes(data).includes("duplicate_attachment_path"));
});

test("contract evidence requirements do not create false missing-file alarms on each invoice", () => {
  const data = base(); data.contracts = [contract()]; data.invoices = [invoice("one", 100, { contractId: "contract" })];
  data.attachments = [attachment()];
  assert.equal(evidenceChecklist(data, "contract", "contract").length, 2);
  assert.deepEqual(evidenceChecklist(data, "invoice", "one"), []);
  data.invoices[0].requiredDocuments = ["invoice"];
  assert.deepEqual(evidenceChecklist(data, "invoice", "one").map(item => [item.documentType, item.present]), [["invoice", false]]);
});

test("invalid attachment entities cannot exploit prototype properties or break validation", () => {
  const data = base(); data.attachments = [attachment()];
  for (const type of ["__proto__", "constructor", "toString"]) {
    const unsafe = structuredClone(data) as unknown as { attachments: { entityType: string }[] };
    unsafe.attachments[0].entityType = type;
    assert.ok(codes(unsafe).includes("reference"));
  }
});

test("inactive attachment history may outlive its parent but active evidence must have a live parent", () => {
  const data = base(); data.attachments = [attachment({ status: "trashed", deletedAt: "2026-01-20T00:00:00Z" })];
  assertValidFinanceData(data);
  data.attachments[0].status = "pending"; assertValidFinanceData(data);
  data.attachments[0].status = "active"; assert.ok(codes(data).includes("reference"));
});

test("recurring forecast is KST/year-based and clamps month-end dates without rolling into next month", () => {
  const data = base(); data.contracts = [contract({ recurrence: { amount: 110, intervalMonths: 1, dayOfMonth: 31 } })];
  const result = computeForecast(data, 2026, { asOfDate: "2026-01-01" });
  assert.equal(result.salesExpected, 1320); assert.equal(result.salesIssued, 0);
  assert.equal(result.items.find(item => item.key.endsWith("2026-02"))?.date, "2026-02-28");
  assert.equal(result.months.length, 12); assert.equal(result.months[0].salesTotal, 110);
  assert.equal(computeForecast(data, 2026, { asOfDate: "2026-10-01" }).salesExpected, 330);
  assert.equal(computeForecast(data, 2027, { now: new Date("2026-12-31T15:00:00Z") }).salesExpected, 0);
});

test("issued and expected amounts do not double count; partial issued remainder is retained", () => {
  const data = base(); data.contracts = [contract({ recurrence: { amount: 110, intervalMonths: 1, dayOfMonth: 31 } })];
  data.invoices = [invoice("jan", 110, { contractId: "contract", scheduleKey: contractScheduleKey("contract", "2026-01") }), invoice("feb", 40, { contractId: "contract", issueDate: "2026-02-10", scheduleKey: contractScheduleKey("contract", "2026-02") })];
  const forecast = computeForecast(data, 2026, { asOfDate: "2026-01-01" });
  assert.equal(forecast.salesIssued, 150); assert.equal(forecast.salesExpected, 1170); assert.equal(forecast.salesTotal, 1320);
  assert.equal(forecast.items.find(item => item.key === "contract:recurring:2026-02")?.amount, 70);
  assert.equal(forecast.items.filter(item => item.kind === "expected" && item.date.startsWith("2026-01")).length, 0);
});

test("invoice issued in previous year fulfills the linked next-year expected occurrence", () => {
  const data = base(); data.contracts = [contract({ id: "old-2025-contract", startDate: "2025-01-01", endDate: "2027-12-31", recurrence: { amount: 110, intervalMonths: 1, dayOfMonth: 31 } })];
  data.invoices = [invoice("advance", 110, { contractId: "old-2025-contract", issueDate: "2025-12-20", scheduleKey: contractScheduleKey("old-2025-contract", "2026-01") })];
  const forecast = computeForecast(data, 2026, { asOfDate: "2026-01-01" });
  assert.equal(forecast.salesIssued, 0); assert.equal(forecast.salesExpected, 1210);
});

test("credits reduce issued totals without becoming negative settlement allocations", () => {
  const data = base(); data.invoices = [invoice("original", 110), invoice("credit", -10)];
  const result = computeForecast(data, 2026, { asOfDate: "2026-01-01" });
  assert.equal(result.salesIssued, 100); assert.equal(result.net, 100);
});

test("single schedule deduplicates unlinked contract invoice; ambiguous multiple schedules do not overstate expected", () => {
  const data = base(); data.contracts = [contract({ schedule: [{ id: "first", dueDate: "2026-03-01", amount: 500 }] })];
  data.invoices = [invoice("part", 200, { contractId: "contract" })];
  assert.equal(computeForecast(data, 2026, { asOfDate: "2026-01-01" }).salesTotal, 500);
  data.contracts[0].schedule!.push({ id: "second", dueDate: "2026-04-01", amount: 500 });
  const result = computeForecast(data, 2026, { asOfDate: "2026-01-01" });
  assert.equal(result.salesIssued, 200); assert.equal(result.salesExpected, 0);
  assert.equal(result.issues[0].code, "forecast_unlinked_invoice");
});

test("canceled/complete contracts stop future expectations while historical invoices remain", () => {
  const data = base(); data.contracts = [contract({ recurrence: { amount: 110, intervalMonths: 1, dayOfMonth: 31 } })];
  data.invoices = [invoice("historical", 110, { contractId: "contract" })];
  for (const status of ["canceled", "completed"] as const) {
    data.contracts[0].status = status;
    const result = computeForecast(data, 2026, { asOfDate: "2026-01-01" });
    assert.equal(result.salesIssued, 110); assert.equal(result.salesExpected, 0);
  }
});

test("unsafe aggregated financial totals fail rather than turning into imprecise KRW", () => {
  const data = base(); data.invoices = [invoice("a", Number.MAX_SAFE_INTEGER), invoice("b", 1)];
  assert.ok(codes(data).includes("aggregate_invoice_money"));
  assert.throws(() => assertValidFinanceData(data), /정수/);
  assert.throws(() => computeForecast(data, 2026, { asOfDate: "2026-01-01" }), /정수/);
});

test("safe individual bank, contract, and repeating amounts cannot overflow aggregate render paths", () => {
  const bank = base();
  bank.bankTransactions = [
    { id: "a", bankAccountId: "bank", date: "2026-01-20", amount: Number.MAX_SAFE_INTEGER, counterparty: "A" },
    { id: "b", bankAccountId: "bank", date: "2026-01-20", amount: -1, counterparty: "B" },
  ];
  assert.ok(codes(bank).includes("aggregate_bank_money"));
  const contracts = base(); contracts.contracts = [contract({ id: "a", totalAmount: Number.MAX_SAFE_INTEGER }), contract({ id: "b", totalAmount: 1 })];
  assert.ok(codes(contracts).includes("aggregate_contract_money"));
  const recurring = base(); recurring.contracts = [contract({ recurrence: { amount: Number.MAX_SAFE_INTEGER, intervalMonths: 1, dayOfMonth: 31 } })];
  assert.ok(codes(recurring).includes("aggregate_forecast_money"));
  assert.throws(() => computeForecast(recurring, 2026, { asOfDate: "2026-01-01" }), /상한/);
});

test("forecast guard reserves credit expansion and empty schedule falls back to the once amount", () => {
  const unit = Math.floor(Number.MAX_SAFE_INTEGER / 8);
  const credits = base(); credits.invoices = [invoice("original", unit * 3), invoice("credit", -unit * 3)];
  assert.ok(!codes(credits).includes("aggregate_invoice_money"));
  assert.ok(codes(credits).includes("aggregate_forecast_money"));
  const once = base();
  once.invoices = [invoice("already-issued", 1)];
  once.contracts = [contract({ totalAmount: Number.MAX_SAFE_INTEGER, expectedDate: "2026-12-31", schedule: [] })];
  assert.ok(codes(once).includes("aggregate_forecast_money"));
  const boundary = base(); boundary.invoices = [invoice("maximum", Number.MAX_SAFE_INTEGER)];
  assertValidFinanceData(boundary);
  assert.equal(computeForecast(boundary, 2026, { asOfDate: "2026-01-01" }).salesIssued, Number.MAX_SAFE_INTEGER);
});
