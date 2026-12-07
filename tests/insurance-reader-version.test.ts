import test from 'node:test';import assert from 'node:assert/strict';import {requireCurrentInsuranceReader} from '../app/hr/reader-version.ts';
const config={target:'production',origin:'https://operating.example.invalid',sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(64)};
test('보험 읽기 전 공개 버전만 확인하고 쿠키·회사자료·키는 보내지 않는다',async()=>{
 let calls=0;await requireCurrentInsuranceReader(config,async(input,init)=>{calls++;assert.equal(new URL(String(input)).origin,config.origin);assert.equal(new URL(String(input)).pathname,'/__binder/release');assert.equal(init?.credentials,'omit');assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');assert.equal(init?.body,undefined);assert.equal(init?.headers,undefined);return new Response(JSON.stringify({environment:'production',sourceCommit:config.sourceCommit,sourceTree:config.sourceTree}));});assert.equal(calls,1);
});
test('이미 열린 구버전·다른 환경·확인 실패는 파일 읽기 전에 멈추며 원본 출력이나 강제 새로고침이 없다',async()=>{
 for(const data of [{environment:'production',sourceCommit:'c'.repeat(40),sourceTree:config.sourceTree},{environment:'demo',sourceCommit:config.sourceCommit,sourceTree:config.sourceTree}])await assert.rejects(requireCurrentInsuranceReader(config,async()=>new Response(JSON.stringify(data))),/이전 보험 읽기/);
 await assert.rejects(requireCurrentInsuranceReader(config,async()=>{throw Error('PRIVATE_RESPONSE_MUST_NOT_ESCAPE');}),error=>error instanceof Error&&!error.message.includes('PRIVATE_RESPONSE')&&error.message.includes('PDF는 전송하지 않았습니다'));
});
test('로컬 검사에서는 외부 운영 버전이나 자격증명에 접근하지 않는다',async()=>{await requireCurrentInsuranceReader({...config,target:'local'},async()=>assert.fail('No external request'));});
