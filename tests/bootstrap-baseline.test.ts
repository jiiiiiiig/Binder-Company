import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {assertBootstrapBaseline} from '../build/bootstrap-baseline.mjs';
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const page='<!doctype html><html lang="ko"><title>Company setup</title></html>';
const headers={'cache-control':'no-store','content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; frame-ancestors 'none'"};
const source='const page='+JSON.stringify(page)+';\nexport default {fetch(){return new Response(page,{status:503,headers:'+JSON.stringify(headers)+'});}};\n';
const metadata={siteId:'secondary',worker:'binder-secondary',versionId:'20261123-0000-4000-8000-000000000001',origin:'https://binder-secondary.example.invalid',projectRef:'ssssssssssssssssssss',accountId:'a'.repeat(32)};
const approval={initialCompanyLaunchApproved:true,staticSetupBaselineOnly:true};
const proof={...metadata,applicationRelease:false,noDatabaseConnection:true,noPrivateKeyInWorker:true,knownSourceVerified:true,sourceSha256:hash(source),pageSha256:hash(page)};
test('reviewed static company setup baseline retains the ERP source-provenance limitation',()=>{
 const result=assertBootstrapBaseline({metadata,approval,proof,source,primary:false});assert.equal(result.noDatabaseConnection,true);assert.equal(result.applicationSourceCommitKnown,false);
});
test('bootstrap baseline cannot certify primary, changed source, app release or unapproved launch',()=>{
 const good={metadata,approval,proof,source,primary:false};
 for(const change of [{primary:true},{approval:{}},{proof:{...proof,versionId:'other'}},{proof:{...proof,projectRef:'anotherprojectrefonly'}},{proof:{...proof,applicationRelease:true}},{proof:{...proof,noDatabaseConnection:false}},{source:source+'fetch("https://other.invalid")'},{proof:{...proof,pageSha256:'0'.repeat(64)}}])assert.throws(()=>assertBootstrapBaseline({...good,...change}));
});
test('even matching fingerprints cannot certify a network-capable Worker as a static baseline',()=>{
 const altered=source.replace('fetch(){','async fetch(){await fetch("https://other.invalid");');assert.throws(()=>assertBootstrapBaseline({metadata,approval,proof:{...proof,sourceSha256:hash(altered)},source:altered,primary:false}));
});
