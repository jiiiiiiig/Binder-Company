import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { DEMO_USERS,verifyDemoBoundary } from '../scripts/demo-boundary-probe.mjs';
const bytes=Buffer.from('SYNTHETIC_IMAGE_BYTES'),checksum=createHash('sha256').update(bytes).digest('hex');
const fixture={origin:'binder-synthetic-v1',attachmentId:'00000000-0000-4000-8000-000000000001',path:'finance/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003.png',checksum};
const config={target:'demo',origin:'https://demo.example.invalid',supabaseUrl:`https://${'d'.repeat(20)}.supabase.co`,publishableKey:'sb_publishable_SYNTHETIC_KEY_ONLY'};
const expected={sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(64)};
const users=Object.fromEntries(DEMO_USERS.map(role=>[role,{email:`binder-${role}@demo.invalid`,password:'SYNTHETIC'}]));
function mock(fault=''){
 const calls:string[]=[];
 const transport:typeof fetch=async(input:RequestInfo|URL,options:RequestInit={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);calls.push(url.href);assert.ok([config.origin,config.supabaseUrl].includes(url.origin));assert.equal(options.redirect,'error');
  const actor=new Headers(options.headers).get('Authorization')?.replace('Bearer SYNTHETIC_','')||'anonymous',json=(value:unknown,status=200)=>Response.json(value,{status});
  if(url.pathname==='/__binder/release')return Response.json({...expected,environment:'demo',...(fault==='version'?{sourceTree:'c'.repeat(64)}:{})},{headers:{'Cache-Control':'no-store','Content-Security-Policy':`connect-src ${config.supabaseUrl}`}});
  if(url.pathname==='/auth/v1/token'){const role=JSON.parse(String(options.body)).email.match(/^binder-(\w+)@/)[1];return role==='unverified'?json({},400):json({access_token:`SYNTHETIC_${role}`});}
  if(url.pathname.endsWith('/binder_finance_role'))return json(actor);
  if(url.pathname.endsWith('/binder_finance_download'))return json({path:fixture.path,checksum,mimeType:'image/png'});
  if(url.pathname.endsWith('/binder_finance_snapshot'))return ['owner','editor','viewer'].includes(actor)?json({role:actor,data:{contracts:[{id:'SYNTHETIC_CONTRACT'}]}}):fault==='rpc-leak'?json({role:'owner'}):json({},403);
  if(url.pathname==='/rest/v1/app_state'){
   if(options.method==='PATCH')return json(fault==='viewer-write'?[{id:1}]:[]);
   return json(actor==='owner'||fault==='row-leak'?[{id:1}]:[]);
  }
  if(url.pathname==='/rest/v1/finance_state')return json(options.method==='PATCH'?[]:actor==='owner'?[{id:1}]:[]);
  if(url.pathname==='/rest/v1/authorized_users')return options.method==='PATCH'?json(fault==='role-write'?[{email:'SYNTHETIC'}]:[]):json(fault==='missing-role-target'?[]:[{email:'binder-viewer@demo.invalid',role:'viewer'}]);
  if(url.pathname.startsWith('/storage/v1/object/public/'))return fault==='public-file'?new Response(bytes):json({},404);
  if(url.pathname.startsWith('/storage/v1/object/list/'))return json([]);
  if(url.pathname.startsWith('/storage/v1/object/'))return ['owner','viewer'].includes(actor)&&fault!=='missing-fixture'?new Response(fault==='wrong-digest'?Buffer.from('WRONG'):bytes):json({},403);
  throw new Error('Unexpected synthetic request');
 };
 return {transport,calls};
}
test('prepared demo verification requires positive fixture reads before accepting denials',async()=>{
 const fake=mock();const result=await verifyDemoBoundary({config,users,fixture,expected,transport:fake.transport});
 assert.equal(result.verified,true);assert.equal(result.authorizationVerified,true);assert.equal(result.storageVerified,true);assert.ok(result.checks.length>=20);
});
for(const fault of ['version','row-leak','rpc-leak','viewer-write','role-write','public-file','missing-fixture','wrong-digest','missing-role-target'])test(`demo probe rejects ${fault} without recording response data`,async()=>{
 const fake=mock(fault);await assert.rejects(verifyDemoBoundary({config,users,fixture,expected,transport:fake.transport}));
});
test('production target and non-synthetic identities are rejected before any request',async()=>{
 const fake=mock();await assert.rejects(verifyDemoBoundary({config:{...config,target:'production'},users,fixture,expected,transport:fake.transport}));
 await assert.rejects(verifyDemoBoundary({config,users:{...users,owner:{email:'not-a-fixture@example.invalid',password:'SYNTHETIC'}},fixture,expected,transport:fake.transport}));assert.equal(fake.calls.length,0);
});
