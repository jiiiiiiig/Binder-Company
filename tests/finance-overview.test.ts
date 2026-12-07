import assert from "node:assert/strict";
import { existsSync,readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname,resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createElement,type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { emptyFinanceData,type FinanceData,type FinanceInvoice } from "../app/finance/model.ts";

// TSX is compiled in memory only; no DOM, browser, network, or runtime file writes.
const root = fileURLToPath(new URL("../", import.meta.url)), nodeRequire = createRequire(import.meta.url);
const cache = new Map<string, { exports: Record<string, unknown> }>();
function load(path: string): Record<string, unknown> {
  const filename = resolve(root, path);
  if (filename.endsWith(".css")) return {};
  if (filename === resolve(root, "app/supabase.ts")) throw new Error("Overview must not import DB/auth");
  const previous = cache.get(filename); if (previous) return previous.exports;
  const fixtureModule = { exports: {} as Record<string, unknown> }; cache.set(filename, fixtureModule);
  const js = ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const requireLocal = (name: string): unknown => {
    if (!name.startsWith(".")) return nodeRequire(name);
    const candidate = resolve(dirname(filename), name), target = [candidate, `${candidate}.ts`, `${candidate}.tsx`].find(value => existsSync(value));
    if (!target) throw new Error(`Missing test module ${name}`);
    return load(target);
  };
  const execute = new vm.Script(`(function(exports,require,module){${js}\n})`, { filename }).runInThisContext() as (...args: unknown[]) => void;
  execute(fixtureModule.exports, requireLocal, fixtureModule);
  return fixtureModule.exports;
}
const overview = load("app/finance/FinanceOverview.tsx");
const project = overview.financeOverviewProjection as (data: FinanceData, filters?: { direction?: "all" | "sale" | "purchase"; unsettledOnly?: boolean; year?: number | "all"; search?: string }) => {
  rows: { invoice: FinanceInvoice; cashRemaining: number; balance: { outstandingAmount: number; cashAllocatedAmount: number; creditOffsetAmount: number } }[];
  receivable: number; payable: number; unallocatedCount: number; unallocatedIncoming: number; unallocatedOutgoing: number; missingEvidenceContracts: number;
  sales: { count: number; supplyAmount: number; vatAmount: number; totalAmount: number };
  purchases: { count: number; supplyAmount: number; vatAmount: number; totalAmount: number }; canceledCount: number;
};
const document = (id: string, totalAmount: number, extra: Partial<FinanceInvoice> = {}): FinanceInvoice => ({ id, direction: "sale", counterparty: "거래처", itemName: "용역", issueDate: "2026-01-10", supplyAmount: totalAmount, vatAmount: 0, totalAmount, kind: totalAmount < 0 ? "credit" : "invoice", status: "issued", ...extra });
function fixture(): FinanceData {
  return { ...emptyFinanceData(),
    contracts: [{ id: "contract", name: "분리된 용역 계약", counterparty: "거래처", direction: "sale", startDate: "2026-01-01", totalAmount: 110000, status: "active", requiredDocuments: ["contract"] }],
    bankAccounts: [{ id: "bank", name: "회사 계좌", bankName: "은행", accountNumber: "0012345", active: true }],
    invoices: [
      document("original", 110000, { supplyAmount: 100000, vatAmount: 10000, contractId: "contract" }),
      document("credit", -110000, { supplyAmount: -100000, vatAmount: -10000, contractId: "contract" }),
      document("purchase", 22000, { direction: "purchase", supplyAmount: 20000, vatAmount: 2000 }),
      document("purchase-credit", -5500, { direction: "purchase", supplyAmount: -5000, vatAmount: -500 }),
      document("canceled", 999, { status: "canceled", issueDate: "2024-01-10" }),
    ],
    bankTransactions: [
      { id: "received", bankAccountId: "bank", date: "2026-01-20", amount: 33000, counterparty: "거래처" },
      { id: "unallocated-in", bankAccountId: "bank", date: "2026-01-21", amount: 1000, counterparty: "다른거래처" },
      { id: "unallocated-out", bankAccountId: "bank", date: "2026-01-22", amount: -500, counterparty: "다른거래처" },
    ],
    allocations: [{ id: "paid", invoiceId: "original", bankTransactionId: "received", amount: 33000 }],
    creditOffsets: [{ id: "offset", invoiceId: "original", creditInvoiceId: "credit", amount: 77000 }],
  };
}

test("overview separates real remaining cash, non-cash offsets, signed VAT totals and canceled records", () => {
  const data = fixture(), before = JSON.stringify(data), result = project(data);
  assert.equal(result.receivable, 5500); assert.equal(result.payable, 55000);
  assert.equal(result.unallocatedCount, 2); assert.equal(result.unallocatedIncoming, 1000); assert.equal(result.unallocatedOutgoing, 500);
  assert.equal(result.missingEvidenceContracts, 1);
  assert.deepEqual(result.sales, { count: 2, supplyAmount: 0, vatAmount: 0, totalAmount: 0 });
  assert.deepEqual(result.purchases, { count: 2, supplyAmount: 15000, vatAmount: 1500, totalAmount: 16500 });
  assert.equal(result.canceledCount, 1);
  const original = result.rows.find(row => row.invoice.id === "original")!;
  assert.equal(original.balance.cashAllocatedAmount, 33000); assert.equal(original.balance.creditOffsetAmount, 77000); assert.equal(original.cashRemaining, 0);
  assert.equal(JSON.stringify(data), before);
});

test("list filters do not silently change the all-period cash obligation cards", () => {
  const data = fixture(), unpaid = project(data, { unsettledOnly: true });
  assert.deepEqual(unpaid.rows.map(row => row.invoice.id).sort(), ["credit", "purchase", "purchase-credit"].sort());
  const year = project(data, { year: 2024 });
  assert.equal(year.rows.length, 1); assert.equal(year.rows[0].invoice.id, "canceled");
  assert.equal(year.receivable, 5500); assert.equal(year.payable, 55000); assert.equal(year.sales.totalAmount, 0);
  assert.equal(project(data, { direction: "purchase" }).rows.length, 2);
  assert.equal(project(data, { search: "분리된 용역 계약" }).rows.length, 2);
});

test("overview has two closed supplementary sections and no standalone forecast navigation", () => {
  const props = { data: fixture(), editable: true, search: "", onAllocate: () => {}, onOpenBank: () => {}, onOpenContracts: () => {}, onOpenInvoice: () => {} };
  const html = renderToStaticMarkup(createElement(overview.default as ComponentType<Record<string, unknown>>, props));
  const disclosures = html.match(/<details\b[^>]*>/g) ?? [];
  assert.equal(disclosures.length, 2); assert.ok(disclosures.every(value => !/\bopen\b/.test(value)));
  assert.match(html, /전체 계산서/); assert.match(html, /부가세/); assert.match(html, /감액 상계/); assert.match(html, /실제 입출금/);
  assert.match(html, /연간 실적·예상/); assert.match(html, /입출금 연결 후보/); assert.match(html, /계약에서 확인/); assert.match(html, /계약 연결/);
  assert.doesNotMatch(html, /<nav\b|<iframe\b|floatingHeader/);
  const readonly = renderToStaticMarkup(createElement(overview.default as ComponentType<Record<string, unknown>>, { ...props, editable: false }));
  assert.doesNotMatch(readonly, /계약에서 확인|계약 연결|확인 후 배분/);
});

test("an entirely offset invoice is labeled non-cash settlement rather than received cash", () => {
  const data = fixture(); data.allocations = []; data.creditOffsets![0].amount = 110000;
  const html = renderToStaticMarkup(createElement(overview.default as ComponentType<Record<string, unknown>>, { data, editable: false, search: "", onAllocate: () => {}, onOpenBank: () => {}, onOpenContracts: () => {}, onOpenInvoice: () => {} }));
  assert.match(html, /상계 완료/);
  assert.doesNotMatch(html, /입금 완료/);
});
