import assert from 'node:assert/strict';
import test from 'node:test';
import { assertBrowserOrigin,createIsolatedFetch,securityHeaders,validateEnvironment } from '../app/environment.mjs';
const registry={
 demo:{origin:'https://demo.example.invalid',projectRef:'d'.repeat(20),workerName:'binder-demo'},
 preview:{origin:'https://preview.example.invalid',projectRef:'d'.repeat(20),workerName:'binder-preview'},
 production:{origin:'https://production.example.invalid',projectRef:'p'.repeat(20),workerName:'binder-production'},
};
const input=(target='demo')=>({target,origin:registry[target as keyof typeof registry].origin,supabaseUrl:`https://${registry[target as keyof typeof registry].projectRef}.supabase.co`,publishableKey:'sb_publishable_SYNTHETIC_KEY_ONLY',sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(64)});
test('missing settings and privileged or legacy keys fail closed',()=>{
 for(const key of Object.keys(input()))assert.throws(()=>validateEnvironment({...input(),[key]:undefined},registry));
 for(const key of ['sb_secret_SYNTHETIC_KEY_ONLY','eyJsynthetic.privileged.token'])assert.throws(()=>validateEnvironment({...input(),publishableKey:key},registry));
});
test('demo and preview reject production endpoints and shared identities',()=>{
 for(const target of ['demo','preview'])assert.throws(()=>validateEnvironment({...input(target),supabaseUrl:input('production').supabaseUrl},registry));
 assert.throws(()=>validateEnvironment(input(),{...registry,production:{...registry.production,projectRef:registry.demo.projectRef}}));
 assert.throws(()=>validateEnvironment(input(),{...registry,production:{...registry.production,origin:registry.demo.origin}}));
 assert.throws(()=>validateEnvironment(input(),{...registry,production:{...registry.production,workerName:registry.demo.workerName}}));
 assert.throws(()=>validateEnvironment(input(),{}));
});
test('altered browser origin and cross-project direct fetch never reach transport',async()=>{
 const config=validateEnvironment(input(),registry);let calls=0;
 const transport=createIsolatedFetch(config,async(_url:RequestInfo|URL,options:RequestInit={})=>{calls++;assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');return new Response('{}');});
 assert.throws(()=>assertBrowserOrigin(config,registry.production.origin));
 assert.throws(()=>transport(`${input('production').supabaseUrl}/rest/v1/app_state`));
 assert.equal(calls,0);await transport(`${config.supabaseUrl}/auth/v1/token`);assert.equal(calls,1);
 const headers=securityHeaders(config);assert.ok(!headers['Content-Security-Policy'].includes(registry.production.projectRef));assert.equal(headers['Cache-Control'],'private, no-store');
});
test('both environment builds retain identical source provenance',()=>{
 const demo=validateEnvironment(input(),registry),production=validateEnvironment(input('production'),registry);
 assert.equal(demo.sourceCommit,production.sourceCommit);assert.equal(demo.sourceTree,production.sourceTree);assert.notEqual(demo.projectRef,production.projectRef);
 assert.equal(validateEnvironment(input('production'),{...registry,production:{...registry.production,workerName:'binder'}}).target,'production');
});
test('local target permits only the local synthetic Supabase instance',()=>{
 const local={...input(),target:'local',origin:'http://127.0.0.1:4173',supabaseUrl:'http://127.0.0.1:54321'};
 assert.equal(validateEnvironment(local,{}).projectRef,'local');
 assert.throws(()=>validateEnvironment({...local,supabaseUrl:input('production').supabaseUrl},{}));
});
test('a new demo can be configured before production without any production connection settings',()=>{
 const demoOnly={demo:registry.demo,preview:{origin:'',projectRef:'',workerName:'binder-preview'},production:{origin:'',projectRef:'',workerName:'binder'}};
 assert.equal(validateEnvironment(input(),demoOnly).target,'demo');
 assert.throws(()=>validateEnvironment(input('production'),{production:registry.production}));
 assert.throws(()=>validateEnvironment(input(),{...demoOnly,production:{...registry.production,projectRef:''}}));
});
