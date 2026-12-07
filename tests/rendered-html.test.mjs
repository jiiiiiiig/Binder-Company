import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const base=process.env.BINDER_TEST_BASE_URL;
if(!base)throw new Error('Explicit loopback QA server required');
const origin=new URL(base);
if(origin.protocol!=='http:'||!['127.0.0.1','localhost'].includes(origin.hostname)||origin.origin!==base)throw new Error('Loopback QA only');
async function render(){return fetch(base+'/',{redirect:'error',headers:{accept:'text/html'}});}

test("server-renders the project management application", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /과제관리시스템/);
  assert.match(html, /바인더/);
  assert.match(html, /BINDER/);
  assert.match(html, /안전한 연결을 확인하고 있습니다/);
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, />History</);
  assert.match(page, /알림\{unreadCount/);
  assert.match(page, /급여표/);
  assert.match(page, /switchGoogleAccount/);
  assert.match(page, /다른 Google 계정 선택/);
  assert.match(page, /googleOAuthOptions/);
  assert.doesNotMatch(html, /Your site is taking shape|codex-preview/);
});

test("keeps history and completed notifications in durable application state", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /history\?: HistoryEntry\[\]/);
  assert.match(page, /notifications\?: AppNotification\[\]/);
  assert.match(page, /completedAt/);
  const notifications=await readFile(new URL('../app/notifications/model.ts',import.meta.url),'utf8');
  assert.match(notifications, /view==='completed'/);
  assert.match(page, /onComplete=\{completeNotification\}/);
  assert.match(page, /HistoryEntry/);
  assert.match(page, /syncNotifications/);
});

test('renders versioned software notes and serves the shared PNG without a data connection',async()=>{
 const response=await fetch(base+'/updates',{redirect:'error',headers:{accept:'text/html'}});assert.equal(response.status,200);const html=await response.text();assert.match(html,/패치노트/);assert.match(html,/1\.1\.2/);assert.match(html,/1\.1\.1/);assert.match(html,/1\.1\.0/);assert.match(html,/1\.0\.0/);
 const logo=await fetch(base+'/binder-logo.png',{redirect:'error'});assert.equal(logo.status,200);assert.match(logo.headers.get('content-type')||'',/^image\/png/);const bytes=new Uint8Array(await logo.arrayBuffer());assert.deepEqual([...bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);
});

test("records exact before-and-after values for phase budgets", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /연차 현금 총액: \$\{won\(oldPhase\.cashBudget\|\|0\)\} → \$\{won\(nextPhase\.cashBudget\|\|0\)\}/);
  assert.match(page, /연차 현물 총액: \$\{won\(oldPhase\.inkindBudget\|\|0\)\} → \$\{won\(nextPhase\.inkindBudget\|\|0\)\}/);
  assert.match(page, /인건비 현금 예산: \$\{won\(oldPhase\.laborCashBudget\|\|0\)\} → \$\{won\(nextPhase\.laborCashBudget\|\|0\)\}/);
  assert.match(page, /인건비 계속비\(현금\):/);
});

test("renders every modal above sticky workspaces through one overlay layer", async () => {
  const [page,css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/v8.css", import.meta.url), "utf8"),
  ]);
  assert.match(page, /createPortal/);
  assert.match(page, /useOverlayLifecycle/);
  assert.match(page, /openActivityPanel/);
  assert.match(page, /openRateDetail/);
  assert.match(css, /--layer-workspace-sticky:60/);
  assert.match(css, /--layer-overlay:1000/);
  assert.match(css, /@layer binder-legacy-priority/);
  assert.match(css, /\.modal-backdrop,\.activity-backdrop\{z-index:var\(--layer-overlay\)/);
  assert.match(css, /body\.overlay-open\{overflow:hidden\}/);
});

test("keeps project table headers sticky without a viewport-level clone", async () => {
  const [page,css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/v8.css", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(page, /floatingHeader|timeline-floating-header/);
  assert.doesNotMatch(css, /timeline-floating-header|timeline-year-height/);
  assert.match(css, /\.resizable-timeline thead\{position:sticky;top:0/);
  assert.match(css, /\.expense-grid-v8 thead\{position:sticky;top:0/);
});

test("offers phase MIX mode with one cash-or-inkind selector for each month", async () => {
  const [page,participation] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/participation.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /<option>MIX<\/option>/);
  assert.match(page, /className=\{`month-kind/);
  assert.match(page, /setMonthKind/);
  assert.match(participation, /monthKinds\?/);
  assert.match(participation, /if\(mode!=="MIX"\)return mode/);
});

test("uses three labor methods without a retirement checkbox and editable payroll defaults", async () => {
  const [page,payroll] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/hr/PayrollPanel.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(page, /<option value="1">1배 · 급여만<\/option>/);
  assert.match(page, /<option value="1\.1">1\.1배 · 기존 지급액 유지<\/option>/);
  assert.match(page, /<option value="actual-insurance">실제 4대보험/);
  assert.doesNotMatch(page, /checked=\{!!d\.includeRetirement\}|인건비 1\.1배 적용 <input/);
  assert.doesNotMatch(payroll, /비과세 기본값:|가족 정보 확인|지급총액|급여대장 · 개인별/);
  assert.match(payroll, /<th rowSpan=\{2\}>기본급<\/th>/);
  assert.match(payroll, /payrollSettingsForMonth/);
  assert.match(payroll, /onChange=\{e=>setSettings\(\{\.\.\.settings,\[key\]:Number\(e\.target\.value\)\}\)\}/);
});

test('insurance amount grid preserves existing notices and separates Excel from PDF masking',async()=>{
 const panel=await readFile(new URL('../app/hr/InsurancePanel.tsx',import.meta.url),'utf8');
 const page=await readFile(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(panel,/보험 금액 · Excel/);assert.match(panel,/<Grid layoutKey="insurance"/);assert.match(panel,/<InsuranceWorkbookUpload/);
 assert.doesNotMatch(panel,/전체 등록 현황|변경 내용 비교|hr-upload-grid|원본 다시 선택|parsed\.pages\.length/);
 assert.match(page,/import Grid from "\.\/TimelineGrid"/);
 assert.match(panel,/import Grid from '\.\.\/TimelineGrid'/);
 assert.match(panel,/내역없음/);assert.match(panel,/금액등록/);
 assert.doesNotMatch(panel,/readOriginal|type="file"|saveInsurance|noticeFromOriginal/);
 const grid=await readFile(new URL('../app/TimelineGrid.tsx',import.meta.url),'utf8');
 const hrCss=await readFile(new URL('../app/hr/hr.css',import.meta.url),'utf8');
 assert.match(grid,/className="timeline-year-label"/);assert.match(hrCss,/\.layout-insurance\{table-layout:fixed\}/);
 assert.match(hrCss,/\.layout-insurance \.timeline-year-label\{position:sticky/);
 assert.doesNotMatch(page,/laborIssues\.join|집행 가능: 현금|누락 금액을 0원으로 합산하지 않습니다/);
});

test('masked insurance downloads support multiple months directly without a preview approval gate',async()=>{
 const panel=await readFile(new URL('../app/hr/EvidencePanel.tsx',import.meta.url),'utf8');
 const css=await readFile(new URL('../app/hr/hr.css',import.meta.url),'utf8');
 assert.match(panel,/증빙 시작 월/);assert.match(panel,/증빙 종료 월/);
 assert.match(panel,/기간 선택/);assert.match(panel,/전체 선택/);assert.match(panel,/원본은 서버로 보내지 않고 이 탭에만 보관/);
 assert.match(panel,/maskEvidenceOriginal/);assert.match(panel,/prepareEvidenceOriginal/);assert.doesNotMatch(panel,/matchSavedOriginal|noticeFromOriginal|saveInsurance|notices:/);
 assert.match(panel,/connectedEvidenceArchive/);assert.match(panel,/originals\.revision/);
 assert.match(panel,/running\.current/);assert.match(panel,/current\.current!==key/);assert.match(panel,/mounted\.current/);
 assert.doesNotMatch(panel,/confirmed|setConfirmed|미리보기|확인했습니다|URL\.createObjectURL/);
 assert.match(css,/\.hr-evidence-months>div\{display:grid/);
 assert.match(css,/@media\(max-width:480px\)[\s\S]*\.hr-evidence-months>div\{grid-template-columns:repeat\(2/);
});

test('local Worker protects page and version responses and serves only reviewed assets',async()=>{
 const version=await fetch(base+'/__binder/release',{redirect:'error'});assert.equal(version.status,200);const value=await version.json();assert.equal(value.environment,'local');assert.match(value.sourceCommit,/^[a-f0-9]{40}$/);assert.match(value.sourceTree,/^[a-f0-9]{64}$/);assert.match(version.headers.get('cache-control')||'',/no-store/);assert.match(version.headers.get('content-security-policy')||'',/127\.0\.0\.1:54321/);
 const template=await fetch(base+'/templates/researcher-clean.xlsx',{redirect:'error'});assert.equal(template.status,200);assert.match(template.headers.get('cache-control')||'',/no-store/);const bytes=new Uint8Array(await template.arrayBuffer());assert.deepEqual([...bytes.slice(0,4)],[80,75,3,4]);
 for(const path of ['/templates/researcher-blue.xlsx','/og.png','/.env','/.git/config']){const response=await fetch(base+path,{redirect:'error'});assert.equal(response.status,404);}
});
