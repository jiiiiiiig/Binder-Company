import {workspaceSources,compatibilityStyles} from './fixtures/presentation-source.mjs';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const match=(value,pattern)=>assert.match(value.replace(/\s+/g,''),new RegExp(pattern.source.replace(/ /g,''),pattern.flags));
const base=process.env.BINDER_TEST_BASE_URL;
if(!base)throw new Error('Explicit loopback QA server required');
const origin=new URL(base);
if(origin.protocol!=='http:'||!['127.0.0.1','localhost'].includes(origin.hostname)||origin.origin!==base)throw new Error('Loopback QA only');
async function render(){return fetch(base+'/',{redirect:'error',headers:{accept:'text/html'}});}

test("server-renders the project management application", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  match(html, /과제관리시스템/);
  match(html, /바인더/);
  match(html, /BINDER/);
  match(html, /안전한 연결을 확인하고 있습니다/);
  const page = await workspaceSources();
  match(page, />History</);
  match(page, /알림\{unreadCount/);
  match(page, /급여표/);
  match(page, /switchGoogleAccount/);
  match(page, /다른 Google 계정 선택/);
  match(page, /googleOAuthOptions/);
  assert.doesNotMatch(html, /Your site is taking shape|codex-preview/);
});

test("keeps history and completed notifications in durable application state", async () => {
  const page = await workspaceSources();
  match(page, /history\?: HistoryEntry\[\]/);
  match(page, /notifications\?: AppNotification\[\]/);
  match(page, /completedAt/);
  const notifications=await readFile(new URL('../app/notifications/model.ts',import.meta.url),'utf8');
  match(notifications, /view==='completed'/);
  match(page, /onComplete=\{completeNotification\}/);
  match(page, /HistoryEntry/);
  match(page, /syncNotifications/);
});

test('renders versioned software notes and serves the shared PNG without a data connection',async()=>{
 const response=await fetch(base+'/updates',{redirect:'error',headers:{accept:'text/html'}});assert.equal(response.status,200);const html=await response.text();match(html,/패치노트/);match(html,/1\.1\.2/);match(html,/1\.1\.1/);match(html,/1\.1\.0/);match(html,/1\.0\.0/);
 const logo=await fetch(base+'/binder-logo.png',{redirect:'error'});assert.equal(logo.status,200);match(logo.headers.get('content-type')||'',/^image\/png/);const bytes=new Uint8Array(await logo.arrayBuffer());assert.deepEqual([...bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);
});

test("records exact before-and-after values for phase budgets", async () => {
  const page = await workspaceSources();
  match(page, /연차 현금 총액: \$\{won\(oldPhase\.cashBudget\|\|0\)\} → \$\{won\(nextPhase\.cashBudget\|\|0\)\}/);
  match(page, /연차 현물 총액: \$\{won\(oldPhase\.inkindBudget\|\|0\)\} → \$\{won\(nextPhase\.inkindBudget\|\|0\)\}/);
  match(page, /인건비 현금 예산: \$\{won\(oldPhase\.laborCashBudget\|\|0\)\} → \$\{won\(nextPhase\.laborCashBudget\|\|0\)\}/);
  match(page, /인건비 계속비\(현금\):/);
});

test("renders every modal above sticky workspaces through one overlay layer", async () => {
  const [page,css] = await Promise.all([
    workspaceSources(),
    compatibilityStyles(),
  ]);
  match(page, /createPortal/);
  match(page, /useOverlayLifecycle/);
  match(page, /openActivityPanel/);
  match(page, /openRateDetail/);
  match(css, /--layer-workspace-sticky:60/);
  match(css, /--layer-overlay:1000/);
  match(css, /@layer binder-legacy-priority/);
  match(css, /\.modal-backdrop,\.activity-backdrop\{z-index:var\(--layer-overlay\)/);
  match(css, /body\.overlay-open\{overflow:hidden;?\}/);
});

test("keeps project table headers sticky without a viewport-level clone", async () => {
  const [page,css] = await Promise.all([
    workspaceSources(),
    compatibilityStyles(),
  ]);
  assert.doesNotMatch(page, /floatingHeader|timeline-floating-header/);
  assert.doesNotMatch(css, /timeline-floating-header|timeline-year-height/);
  match(css, /\.resizable-timeline thead\{position:sticky;top:0/);
  match(css, /\.expense-grid-v8 thead\{position:sticky;top:0/);
});

test("offers phase MIX mode with one cash-or-inkind selector for each month", async () => {
  const [page,participation] = await Promise.all([
    workspaceSources(),
    readFile(new URL("../app/participation.ts", import.meta.url), "utf8"),
  ]);
  match(page, /<option>MIX<\/option>/);
  match(page, /className=\{`month-kind/);
  match(page, /setMonthKind/);
  match(participation, /monthKinds\?/);
  match(participation, /if\(mode!=="MIX"\)return mode/);
});

test("uses three labor methods without a retirement checkbox and editable payroll defaults", async () => {
  const [page,payroll] = await Promise.all([
    workspaceSources(),
    readFile(new URL("../app/hr/PayrollPanel.tsx", import.meta.url), "utf8"),
  ]);
  match(page, /<option value="1">1배 · 급여만<\/option>/);
  match(page, /<option value="1\.1">1\.1배 · 기존 지급액 유지<\/option>/);
  match(page, /<option value="actual-insurance">실제 4대보험/);
  assert.doesNotMatch(page, /checked=\{!!d\.includeRetirement\}|인건비 1\.1배 적용 <input/);
  assert.doesNotMatch(payroll, /비과세 기본값:|가족 정보 확인|지급총액|급여대장 · 개인별/);
  match(payroll, /<th rowSpan=\{2\}>기본급<\/th>/);
  match(payroll, /payrollSettingsForMonth/);
  match(payroll, /onChange=\{e=>setSettings\(\{\.\.\.settings,\[key\]:Number\(e\.target\.value\)\}\)\}/);
});

test('insurance amount grid preserves existing notices and separates Excel from PDF masking',async()=>{
 const panel=await readFile(new URL('../app/hr/InsurancePanel.tsx',import.meta.url),'utf8');
 const page=await workspaceSources();
 match(panel,/보험 금액 · Excel/);match(panel,/<Grid layoutKey="insurance"/);match(panel,/<InsuranceWorkbookUpload/);
 assert.doesNotMatch(panel,/전체 등록 현황|변경 내용 비교|hr-upload-grid|원본 다시 선택|parsed\.pages\.length/);
 match(page,/importGridfrom"\.\.\/\.\.\/TimelineGrid"/);
 match(panel,/import Grid from '\.\.\/TimelineGrid'/);
 match(panel,/내역없음/);match(panel,/금액등록/);
 assert.doesNotMatch(panel,/readOriginal|type="file"|saveInsurance|noticeFromOriginal/);
 const grid=await readFile(new URL('../app/TimelineGrid.tsx',import.meta.url),'utf8');
 const hrCss=await readFile(new URL('../app/hr/hr.css',import.meta.url),'utf8');
 match(grid,/className="timeline-year-label"/);match(hrCss,/\.layout-insurance\{table-layout:fixed\}/);
 match(hrCss,/\.layout-insurance \.timeline-year-label\{position:sticky/);
 assert.doesNotMatch(page,/laborIssues\.join|집행 가능: 현금|누락 금액을 0원으로 합산하지 않습니다/);
});

test('masked insurance downloads support multiple months directly without a preview approval gate',async()=>{
 const panel=await readFile(new URL('../app/hr/EvidencePanel.tsx',import.meta.url),'utf8');
 const css=await readFile(new URL('../app/hr/hr.css',import.meta.url),'utf8');
 match(panel,/증빙 시작 월/);match(panel,/증빙 종료 월/);
 match(panel,/기간 선택/);match(panel,/전체 선택/);match(panel,/원본은 서버로 보내지 않고 이 탭에만 보관/);
 match(panel,/maskEvidenceOriginal/);match(panel,/prepareEvidenceOriginal/);assert.doesNotMatch(panel,/matchSavedOriginal|noticeFromOriginal|saveInsurance|notices:/);
 match(panel,/connectedEvidenceArchive/);match(panel,/originals\.revision/);
 match(panel,/running\.current/);match(panel,/current\.current!==key/);match(panel,/mounted\.current/);
 assert.doesNotMatch(panel,/confirmed|setConfirmed|미리보기|확인했습니다|URL\.createObjectURL/);
 match(css,/\.hr-evidence-months>div\{display:grid/);
 match(css,/@media\(max-width:480px\)[\s\S]*\.hr-evidence-months>div\{grid-template-columns:repeat\(2/);
});

test('local Worker protects page and version responses and serves only reviewed assets',async()=>{
 const version=await fetch(base+'/__binder/release',{redirect:'error'});assert.equal(version.status,200);const value=await version.json();assert.equal(value.environment,'local');match(value.sourceCommit,/^[a-f0-9]{40}$/);match(value.sourceTree,/^[a-f0-9]{64}$/);match(version.headers.get('cache-control')||'',/no-store/);match(version.headers.get('content-security-policy')||'',/127\.0\.0\.1:54321/);
 const template=await fetch(base+'/templates/researcher-clean.xlsx',{redirect:'error'});assert.equal(template.status,200);match(template.headers.get('cache-control')||'',/no-store/);const bytes=new Uint8Array(await template.arrayBuffer());assert.deepEqual([...bytes.slice(0,4)],[80,75,3,4]);
 for(const path of ['/templates/researcher-blue.xlsx','/og.png','/.env','/.git/config']){const response=await fetch(base+path,{redirect:'error'});assert.equal(response.status,404);}
});

