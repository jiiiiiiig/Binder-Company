import test from 'node:test';
import assert from 'node:assert/strict';
import {newestVersions} from '../app/hr/versions.ts';
test('HR: 늦게 도착한 조회 결과가 방금 저장한 버전을 덮어쓰지 않는다',()=>{
 const previous=[{id:'A',version:2,amount:20},{id:'B',version:1,amount:30}];
 assert.deepEqual(newestVersions(previous,[{id:'A',version:1,amount:10}],r=>r.id),previous);
 assert.equal(newestVersions(previous,[{id:'A',version:3,amount:40}],r=>r.id)[0].amount,40);
});
