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
import type { FinanceData,FinanceInvoice } from "../app/finance/model.ts";

// Source guards complement (not replace) browser checks of auth/poll races. The SSR
// loader keeps compilation in memory and rejects every DB/auth request outright.
const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const syntax = (path: string) => ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function nodes(root: ts.Node): ts.Node[] { const result: ts.Node[] = []; const visit = (node: ts.Node) => { result.push(node); ts.forEachChild(node, visit); }; visit(root); return result; }
function unwrap(node: ts.Node): ts.Node { return ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node; }
function path(node: ts.Node): string {
  node = unwrap(node);
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return `${path(node.expression)}.${node.name.text}`;
  return "";
}
const hasPath = (node: ts.Node, value: string) => nodes(node).some(item => path(item) === value);
const callNodes = (node: ts.Node, name: string) => nodes(node).filter(ts.isCallExpression).filter(call => path(call.expression) === name);
const textLiterals = (node: ts.Node) => nodes(node).filter(ts.isStringLiteralLike).map(item => item.text);
function variable(node: ts.Node, name: string): ts.VariableDeclaration {
  const found = nodes(node).find(item => ts.isVariableDeclaration(item) && ts.isIdentifier(item.name) && item.name.text === name);
  assert.ok(found && ts.isVariableDeclaration(found), `Missing variable ${name}`); return found;
}
function body(node: ts.Node, name: string): ts.Node {
  let initializer: ts.Node | undefined = variable(node, name).initializer;
  if (initializer && ts.isCallExpression(initializer)) initializer = initializer.arguments[0];
  assert.ok(initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)), `${name} is not a function`);
  return initializer.body;
}
const isIncrement = (node: ts.Node, target: string) => (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && node.operator === ts.SyntaxKind.PlusPlusToken && path(node.operand) === target;
const assignments = (node: ts.Node, target: string) => nodes(node).filter(ts.isBinaryExpression).filter(item => item.operatorToken.kind === ts.SyntaxKind.EqualsToken && path(item.left) === target);
const returns = (node: ts.Node) => nodes(node).some(ts.isReturnStatement);

test("auth token renewal preserves the same user's workspace and ignores stale identities", () => {
  const source = syntax("app/finance/page.tsx"), attributes = nodes(source).filter(ts.isJsxAttribute).filter(item => item.name.getText(source) === "key");
  const keys = attributes.map(item => item.initializer && ts.isJsxExpression(item.initializer) && item.initializer.expression ? path(item.initializer.expression) : "");
  assert.ok(keys.includes("viewer.userId")); assert.ok(keys.every(key => !key.endsWith(".access_token") && !key.endsWith(".token")));
  assert.ok(nodes(source).filter(ts.isIfStatement).some(item => hasPath(item.expression, "identity.current") && hasPath(item.expression, "session.user.id") && callNodes(item.thenStatement, "setViewer").some(call => call.arguments[0]?.kind === ts.SyntaxKind.NullKeyword)));
  assert.ok(nodes(source).some(item => isIncrement(item, "authGeneration.current")));
  assert.ok(nodes(source).filter(ts.isIfStatement).some(item => hasPath(item.expression, "request") && hasPath(item.expression, "authGeneration.current") && hasPath(item.expression, "session.user.id") && returns(item.thenStatement)));
  assert.ok(callNodes(source, "supabase.auth.onAuthStateChange").some(call => call.arguments.some(argument => callNodes(argument, "setTimeout").length > 0)));
});

test("poll refresh never replaces an unsaved aggregate or an open editing dialog", () => {
  const source = syntax("app/finance/FinanceWorkspace.tsx"), refresh = body(source, "refresh");
  assert.ok(assignments(source, "editingDialogRef.current").some(item => hasPath(item.right, "dialog.type") && textLiterals(item.right).includes("evidence")));
  const apply = callNodes(refresh, "setData").find(call => path(call.arguments[0]) === "snapshot.data"); assert.ok(apply);
  assert.ok(nodes(refresh).filter(ts.isIfStatement).some(item => hasPath(item.expression, "dirtyRef.current") && hasPath(item.expression, "editingDialogRef.current") && returns(item.thenStatement) && item.end <= apply.getStart()));
  assert.ok(nodes(refresh).filter(ts.isIfStatement).some(item => ["request", "operation.current", "snapshot.revision", "revisionRef.current"].every(value => hasPath(item.expression, value)) && returns(item.thenStatement) && item.end <= apply.getStart()));
});

test("manual mutations invalidate older polls and save commits the returned revision before data", () => {
  const source = syntax("app/finance/FinanceWorkspace.tsx"), mutate = body(source, "mutate"), save = body(source, "save");
  const mutateApply = callNodes(mutate, "setData")[0], validate = callNodes(mutate, "assertValidFinanceData")[0];
  assert.ok(validate.pos < mutateApply.pos);
  assert.ok(nodes(mutate).some(item => isIncrement(item, "operation.current") && item.pos > validate.pos && item.end < mutateApply.pos));
  assert.ok(assignments(mutate, "dirtyRef.current").some(item => item.right.kind === ts.SyntaxKind.TrueKeyword && item.end < mutateApply.pos));
  const saveApply = callNodes(save, "setData").find(call => path(call.arguments[0]) === "snapshot.data"); assert.ok(saveApply);
  assert.ok(assignments(save, "revisionRef.current").some(item => path(item.right) === "snapshot.revision" && item.end < saveApply.pos));
  assert.ok(assignments(save, "dirtyRef.current").some(item => item.right.kind === ts.SyntaxKind.FalseKeyword && item.end < saveApply.pos));
  assert.ok(callNodes(save, "saveFinance").some(call => path(call.arguments[0]) === "candidate" && path(call.arguments[1]) === "revision"));
  assert.ok(["42501", "28000", "401", "PGRST301"].every(code => textLiterals(save).includes(code)));
  assert.ok(callNodes(save, "revokeRef.current").length > 0);
});

test("forecast year remains bounded inside overview and membership saves keep server revision", () => {
  const overview = syntax("app/finance/FinanceOverview.tsx"), settings = syntax("app/settings/GlobalAccessAdmin.tsx");
  assert.ok(callNodes(overview, "Number.isInteger").length > 0);
  assert.ok(nodes(overview).filter(ts.isNumericLiteral).some(item => item.text === "1900"));
  assert.ok(nodes(overview).filter(ts.isNumericLiteral).some(item => item.text === "2199"));
  assert.ok(callNodes(settings, "upsertMember").some(call => path(call.arguments[0]) === "plan.finance" && path(call.arguments[1]) === "plan.finance.version"));
  const save = body(settings, "save");
  assert.ok(nodes(save).filter(ts.isIfStatement).some(item => callNodes(item.expression, "getFinanceAccess").length > 0 && textLiterals(item.expression).includes("owner") && callNodes(item.thenStatement, "deniedRef.current").length > 0 && returns(item.thenStatement)));
});

test("workspace exposes only contract-flow and overview tabs; evidence and access are not standalone views", () => {
  const source = syntax("app/finance/FinanceWorkspace.tsx"), labels = variable(source, "labels").initializer;
  assert.ok(labels && ts.isObjectLiteralExpression(labels));
  const keys = labels.properties.filter(ts.isPropertyAssignment).map(item => ts.isIdentifier(item.name) || ts.isStringLiteral(item.name) ? item.name.text : "");
  assert.deepEqual(keys.sort(), ["contracts", "overview"]);
  assert.ok(callNodes(source, "setDialog").length > 0);
  assert.ok(textLiterals(source).includes("evidence"));
  assert.equal(nodes(source).filter(ts.isFunctionDeclaration).some(item => item.name?.text === "FinanceMembers"), false);
});

const nodeRequire = createRequire(import.meta.url);
let forbiddenCalls = 0;
const forbidden = () => { forbiddenCalls += 1; throw new Error("SSR must never call production DB/auth"); };
const blockedSupabase = { rpc: forbidden, from: forbidden, auth: { getSession: forbidden, setSession: forbidden, onAuthStateChange: forbidden, signOut: forbidden, signInWithOAuth: forbidden } };
const moduleCache = new Map<string, { exports: Record<string, unknown> }>();
function loadLocal(path: string): Record<string, unknown> {
  const filename = resolve(root, path);
  if (filename === resolve(root, "app/supabase.ts")) return { supabase: blockedSupabase };
  if (filename.endsWith(".css")) return {};
  const cached = moduleCache.get(filename);
  if (cached) return cached.exports;
  const fixtureModule = { exports: {} as Record<string, unknown> };
  moduleCache.set(filename, fixtureModule);
  const source = ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const localRequire = (specifier: string): unknown => {
    if(specifier==="next/link")return nodeRequire(resolve(root,"node_modules/vinext/dist/shims/link.js"));
    if (!specifier.startsWith(".")) return nodeRequire(specifier);
    const base = resolve(dirname(filename), specifier);
    const resolved = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`].find(candidate => existsSync(candidate));
    if (!resolved) throw new Error(`Cannot resolve test module ${specifier}`);
    return loadLocal(resolved);
  };
  const execute = new vm.Script(`(function(exports,require,module,__filename,__dirname){${source}\n})`, { filename }).runInThisContext() as (...args: unknown[]) => void;
  execute(fixtureModule.exports, localRequire, fixtureModule, filename, dirname(filename));
  return fixtureModule.exports;
}
const component = (path: string, name = "default") => loadLocal(path)[name] as ComponentType<Record<string, unknown>>;

test("finance auth and local/readonly workspaces server-render without DB or auth side effects", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL, previousKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://finance-ssr-test.invalid";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_finance_test_only";
  try {
    const auth = renderToStaticMarkup(createElement(component("app/finance/page.tsx")));
    assert.match(auth, /안전한 연결을 확인하고 있습니다/);
    assert.doesNotMatch(auth, /preview@local|로컬 점검/);
    const owner = renderToStaticMarkup(createElement(component("app/finance/FinanceWorkspace.tsx"), {
      viewer: { email: "preview@local", name: "로컬 점검", role: "owner", hrAllowed: true, local: true }, onSignOut: async () => {}, onAccessRevoked: () => {},
    }));
    assert.match(owner, /HR·과제관리/); assert.match(owner, /매출·매입관리/); assert.match(owner, /엑셀 가져오기/);
    assert.match(owner, /로컬 점검 · 운영 자료·파일을 저장하지 않습니다/);
    const tabs = owner.match(/<nav\b[^>]*class="[^"]*\bfinance-nav\b[^"]*"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    assert.equal((tabs.match(/<button\b/g) ?? []).length, 2);
    assert.match(tabs, /계약·거래관리/); assert.match(tabs, /전체 현황/);
    assert.doesNotMatch(tabs, /권한|증빙|매출<|매입<|연간 예상/);
    const viewer = renderToStaticMarkup(createElement(component("app/finance/FinanceWorkspace.tsx"), {
      viewer: { email: "reader@example.invalid", name: "조회자", role: "viewer", hrAllowed: false, local: false }, onSignOut: async () => {}, onAccessRevoked: () => {},
    }));
    assert.doesNotMatch(viewer, /HR·과제관리|엑셀 가져오기|업무 권한/);
    assert.equal(forbiddenCalls, 0);
  } finally {
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previousKey;
  }
});

test("global settings navigation is owner-only and its route verifies server owner access", () => {
  const navigation = component("app/ModuleNav.tsx");
  const owner = renderToStaticMarkup(createElement(navigation, { active: "finance", email: "owner@example.invalid", hrAllowed: true, financeAllowed: true, settingsAllowed: true }));
  const editor = renderToStaticMarkup(createElement(navigation, { active: "finance", email: "editor@example.invalid", hrAllowed: true, financeAllowed: true }));
  assert.match(owner, /href="\/settings"/); assert.match(owner, /전체 설정/);
  assert.doesNotMatch(editor, /href="\/settings"|전체 설정/);
  const settings = syntax("app/settings/page.tsx"), load = body(settings, "load");
  const ownerGuard = nodes(load).filter(ts.isIfStatement).find(item => hasPath(item.expression, "role") && textLiterals(item.expression).includes("owner") && callNodes(item.thenStatement, "setViewer").some(call => call.arguments[0]?.kind === ts.SyntaxKind.NullKeyword) && returns(item.thenStatement));
  assert.ok(ownerGuard);
  assert.ok(callNodes(load, "getFinanceAccess").some(call => call.end < ownerGuard.pos));
  const auth = renderToStaticMarkup(createElement(component("app/settings/page.tsx")));
  assert.match(auth, /관리자 연결을 확인하고 있습니다/);
  assert.doesNotMatch(auth, /settings-table|사용자 권한/);
  assert.equal(forbiddenCalls, 0);
});

type AuditCase = { id: string; action: string; actor_email: string; created_at: string; target: string; before_value: unknown; after_value: unknown };
type AuditScope = { contract: Record<string, unknown> | null; invoices: Record<string, unknown>[]; allocations: Record<string, unknown>[]; creditOffsets: Record<string, unknown>[]; bankTransactions: Record<string, unknown>[] };
function historyFixture(): FinanceData {
  const empty = (loadLocal("app/finance/model.ts").emptyFinanceData as () => FinanceData)();
  const invoice = (id: string, contractId: string, totalAmount: number): FinanceInvoice => ({ id, contractId, direction: "sale", counterparty: `PARTY-${contractId}`, itemName: `ITEM-${contractId}`, issueDate: "2026-01-10", supplyAmount: totalAmount, vatAmount: 0, totalAmount, kind: "invoice", status: "issued" });
  return { ...empty,
    contracts: ["selected", "unrelated"].map(id => ({ id, name: `CONTRACT-${id}`, direction: "sale", counterparty: `PARTY-${id}`, startDate: "2026-01-01", totalAmount: 1000, requiredDocuments: [], status: "active" })),
    invoices: [invoice("invoice-selected", "selected", 100), invoice("invoice-unrelated", "unrelated", 200)],
    bankAccounts: [{ id: "bank", name: "회사계좌", bankName: "은행", accountNumber: "0001", active: true }],
    bankTransactions: [{ id: "bank-selected", bankAccountId: "bank", date: "2026-01-20", amount: 100, counterparty: "PARTY-selected" }, { id: "bank-unrelated", bankAccountId: "bank", date: "2026-01-20", amount: 200, counterparty: "PARTY-unrelated" }],
    allocations: [{ id: "allocation-selected", invoiceId: "invoice-selected", bankTransactionId: "bank-selected", amount: 100 }, { id: "allocation-unrelated", invoiceId: "invoice-unrelated", bankTransactionId: "bank-unrelated", amount: 200 }],
  };
}
const audit = (before: FinanceData, after: FinanceData): AuditCase => ({ id: "audit", action: "state.save", actor_email: "editor@example.invalid", created_at: "2026-01-20T00:00:00Z", target: "state", before_value: { revision: 1, updated_at: "old", payload: before }, after_value: { revision: 2, updated_at: "new", payload: after } });

test("contract history removes unrelated contracts, invoices, allocations and bank records", () => {
  const history = loadLocal("app/finance/FinanceContractHistory.tsx"), scope = history.contractAuditScope as (value: unknown, contractId: string) => AuditScope;
  const data = historyFixture(), selected = scope({ revision: 50, payload: data }, "selected");
  assert.equal(selected.contract?.id, "selected");
  assert.deepEqual(selected.invoices.map(item => item.id), ["invoice-selected"]);
  assert.deepEqual(selected.allocations.map(item => item.id), ["allocation-selected"]);
  assert.deepEqual(selected.bankTransactions.map(item => item.id), ["bank-selected"]);
  assert.doesNotMatch(JSON.stringify(selected), /unrelated/);
  assert.deepEqual(scope(null, "selected"), { contract: null, invoices: [], allocations: [], creditOffsets: [], bankTransactions: [] });
});

test("contract history ignores unrelated saves and emits only selected-contract before/after values", () => {
  const history = loadLocal("app/finance/FinanceContractHistory.tsx"), relevant = history.relevantContractAudit as (row: AuditCase, contractId: string, data: FinanceData) => { before: unknown; after: unknown } | null;
  const before = historyFixture(), unrelated = structuredClone(before);
  unrelated.contracts[1].name = "UNRELATED-CHANGED"; unrelated.invoices[1].memo = "UNRELATED-MEMO"; unrelated.bankTransactions[1].memo = "UNRELATED-BANK";
  assert.equal(relevant(audit(before, unrelated), "selected", unrelated), null);
  const changed = structuredClone(unrelated); changed.contracts[0].name = "SELECTED-CHANGED";
  const selected = relevant(audit(before, changed), "selected", changed);
  assert.ok(selected); assert.match(JSON.stringify(selected.after), /SELECTED-CHANGED/);
  assert.doesNotMatch(JSON.stringify(selected), /UNRELATED-|invoice-unrelated|bank-unrelated/);
  assert.equal(relevant({ ...audit(before, changed), action: "member.update" }, "selected", changed), null);
  const ownFile: AuditCase = { ...audit(before, changed), action: "attachment.finalize", target: "historical-file", before_value: null, after_value: { entity_type: "contract", entity_id: "selected", file_name: "선택계약.pdf" } };
  assert.ok(relevant(ownFile, "selected", changed));
  assert.equal(relevant({ ...ownFile, after_value: { entity_type: "contract", entity_id: "unrelated" } }, "selected", changed), null);
  assert.equal(forbiddenCalls, 0);
});

test("KRW input keeps the unit outside the input and evidence local preview disables file mutation", () => {
  const money = renderToStaticMarkup(createElement(component("app/finance/FinanceForms.tsx", "MoneyField"), { label: "공급가액", value: 123000, onChange: () => {} }));
  assert.match(money, /value="123000"/);
  assert.match(money, /<span>원<\/span>/);
  assert.doesNotMatch(money, /value="[^"]*원/);
  const evidence = renderToStaticMarkup(createElement(component("app/finance/FinanceEvidencePanel.tsx"), {
    data: { schemaVersion: 1, contracts: [], invoices: [], bankAccounts: [], bankTransactions: [], allocations: [], attachments: [] }, entityType: "contract", entityId: "local-draft", onRefresh: async () => {}, onClose: () => {}, readOnly: false, local: true, dirty: false,
  }));
  assert.match(evidence, /로컬 미리보기/);
  assert.match(evidence, /<fieldset[^>]*disabled/);
  assert.doesNotMatch(evidence, /<iframe|<object|dangerouslySetInnerHTML/);
  assert.equal(forbiddenCalls, 0);
});

test("demo password entry uses Auth and does not render in production",()=>{
 const previous=process.env.NEXT_PUBLIC_BINDER_ENVIRONMENT;
 try{
  process.env.NEXT_PUBLIC_BINDER_ENVIRONMENT='production';assert.equal(renderToStaticMarkup(createElement(component('app/DemoLogin.tsx'))),'');
  process.env.NEXT_PUBLIC_BINDER_ENVIRONMENT='demo';const html=renderToStaticMarkup(createElement(component('app/DemoLogin.tsx')));assert.match(html,/type="password"/);assert.match(html,/데모 계정으로 로그인/);assert.equal(forbiddenCalls,0);
 }finally{if(previous===undefined)delete process.env.NEXT_PUBLIC_BINDER_ENVIRONMENT;else process.env.NEXT_PUBLIC_BINDER_ENVIRONMENT=previous;}
});
