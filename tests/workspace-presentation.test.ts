import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
const read=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function render(path:string,props:Record<string,unknown>){const output=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,mod={exports:{} as {default:import('react').ComponentType<Record<string,unknown>>}};vm.runInNewContext(output,{require:createRequire(import.meta.url),module:mod,exports:mod.exports});return renderToStaticMarkup(createElement(mod.exports.default,props));}
test('workspace navigation retains all menu destinations and viewer visibility',()=>{
 const admin=render('app/ui/WorkspaceNav.tsx',{selected:'labor',readOnly:false,onSelect:()=>{}}),viewer=render('app/ui/WorkspaceNav.tsx',{selected:'rates',readOnly:true,onSelect:()=>{}});
 assert.equal((admin.match(/<button/g)||[]).length,7);assert.equal((viewer.match(/<button/g)||[]).length,5);assert.match(admin,/aria-current="page"[^>]*>과제별 인건비/);assert.match(viewer,/aria-current="page"[^>]*>참여율/);assert.doesNotMatch(viewer,/보험 금액·PDF|급여대장/);
 assert.equal((admin.match(/<option /g)||[]).length,7);assert.equal((viewer.match(/<option /g)||[]).length,5);assert.match(admin,/<option value="labor" selected="">과제별 인건비/);assert.match(viewer,/<option value="rates" selected="">참여율/);
});
test('presentation components add no persistence, networking, authorization or calculations',()=>{
 for(const file of readdirSync(new URL('../app/ui/',import.meta.url)).filter(n=>n.endsWith('.tsx'))){const text=read('app/ui/'+file);assert.doesNotMatch(text,/supabase|fetch\(|localStorage|sessionStorage|useEffect|useState|calculatePayroll|calculateLaborMonth/);}
 const page=read('app/workspace/WorkspaceView.tsx');assert.match(page,/onSelect=\{\(?next\)?\s*=>\s*navigateAfterSave\(\(\)\s*=>\s*setTab\(next\)\)\}/);
 assert.match(render('app/ui/WorkspaceLoading.tsx',{busy:true}),/role="status"/);assert.equal(render('app/ui/WorkspaceLoading.tsx',{busy:false}),'');
});
test('design modules keep one explicit cascade, bounded tables and keyboard focus without important overrides',()=>{
 const order=read('app/styles/order.css');assert.match(order,/binder-legacy, binder-legacy-priority, binder-foundation, binder-shell/);
 for(const file of readdirSync(new URL('../app/styles/',import.meta.url)).filter(n=>n.endsWith('.css'))){assert.doesNotMatch(read('app/styles/'+file),/!important/);}
 const tables=read('app/styles/tables.css'),shell=read('app/styles/shell.css');assert.match(tables,/overflow:auto;scrollbar-gutter:stable/);assert.match(tables,/font-variant-numeric:tabular-nums/);assert.match(shell,/width:calc\(100% - var\(--ui-sidebar\)\)/);assert.match(read('app/styles/foundation.css'),/:focus-visible/);
});
test('PDF upload has one workspace, name links follow it, and labor contains no PDF notice',()=>{
 const page=['WorkspaceView.tsx','views/ProjectLaborView.tsx','views/InsuranceViews.tsx'].map(p=>read('app/workspace/'+p)).join('\n').replace(/\s+/g,' ');assert.doesNotMatch(page,/<EvidencePanel\b|InsuranceEvidenceShortcut|보험 PDF로 이동/);assert.match(page,/<ResearcherPanel project=\{project\}/);
 const region=page.slice(page.indexOf('tab === "insurance"'));assert.ok(region.indexOf('<InsurancePanel ')<region.indexOf('<InsuranceDocuments '));assert.ok(region.indexOf('<InsuranceDocuments ')<region.indexOf('<InsuranceNameLinksPanel '));
 assert.match(read('app/hr/InsuranceDocuments.tsx'),/<EvidencePanel\b/);assert.match(read('app/hr/InsuranceNameLinksPanel.tsx'),/aria-label="문서 이름과 직원 연결"/);
 const fixtureModule=read('app/ModuleNav.tsx');assert.match(fixtureModule,/role="group" aria-label="업무 영역 전환"/);assert.match(fixtureModule,/binder-area-button/);assert.match(fixtureModule,/binder-global-tools/);assert.match(fixtureModule,/event\.preventDefault\(\);\s*onNavigate\(href\)/);
});
