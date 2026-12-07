import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
import {securityHeaders} from '../app/environment.mjs';
test('all shipped OCR assets match the reviewed public-only pinned manifest',()=>{
 const manifest=JSON.parse(readFileSync('config/ocr-assets.json','utf8')),approved=JSON.parse(readFileSync('config/public-assets.json','utf8'));
 assert.equal(manifest.runtime,'tesseract.js@7.0.0');assert.equal(manifest.privateDocumentsIncluded,false);assert.equal(manifest.publicRuntimeAndModelsOnly,true);assert.equal(manifest.files.length,11);
 for(const asset of manifest.files){assert.match(asset.path,/^ocr\/v7\/[a-zA-Z0-9./_-]+$/);assert.ok(!asset.path.includes('..'));const bytes=readFileSync('public/'+asset.path);assert.equal(bytes.length,asset.bytes);assert.ok(bytes.length<25*1024*1024);assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256);assert.equal(approved.reviewedSha256[asset.path],asset.sha256);}
});
test('OCR permits local WASM without enabling JavaScript eval or new network destinations',()=>{
 const policy=securityHeaders({target:'demo',origin:'https://binder.example.invalid',supabaseUrl:'https://demo.example.invalid',publishableKey:'sb_publishable_EXAMPLE',sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(64),projectRef:'d'.repeat(20)})['Content-Security-Policy'];
 const directive=(name:string)=>policy.split(';').map(s=>s.trim()).find(s=>s.startsWith(name+' '))!;
 assert.ok(directive('script-src').includes("'wasm-unsafe-eval'"));assert.ok(!directive('script-src').split(' ').includes("'unsafe-eval'"));
 assert.equal(directive('connect-src'),"connect-src 'self' https://demo.example.invalid wss://demo.example.invalid");assert.equal(directive('worker-src'),"worker-src 'self' blob:");
});
