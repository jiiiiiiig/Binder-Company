import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
 normalizeInsuranceName,insuranceNameMapping,insuranceNameChoices,
 type InsuranceNameLink,
} from '../app/hr/name-links.ts';

const employees=[{id:'staff-1',name:'프랏'},{id:'staff-2',name:'다른직원'},{id:'staff-3',name:'Alice KIM'}];
const people=[{key:'row-1',name:'귈라트알데흐'},{key:'row-2',name:'다른직원'}];

test('보험 이름 연결: 한 번 확인한 연결을 다음 파일과 새 세션에서 재사용하고 이름을 추측하지 않는다',()=>{
 const empty:InsuranceNameLink[]=[];
 assert.deepEqual(insuranceNameMapping(people,employees,empty),{'row-1':'','row-2':'staff-2'});
 const confirmed={'row-1':'staff-1','row-2':'staff-2'};
 const choices=insuranceNameChoices(people,confirmed,employees,empty);
 assert.equal(choices.length,1);
 assert.equal(normalizeInsuranceName(choices[0].documentName),'귈라트알데흐');
 assert.equal(choices[0].employeeId,'staff-1');assert.equal(choices[0].expectedEmployeeId,null);
 // Persisted names/IDs only: no previous LocalOriginal or PDF bytes are available in this session.
 const restored=JSON.parse(JSON.stringify(choices)) as InsuranceNameLink[];
 const nextFile=[{key:'row-21',name:'귈라트알데흐'},{key:'row-5',name:'프랏'}];
 assert.deepEqual(insuranceNameMapping(nextFile,employees,restored),{'row-21':'staff-1','row-5':'staff-1'});
 assert.deepEqual(insuranceNameMapping([{key:'row-1',name:'귈라트알데프'}],employees,restored),{'row-1':''},'오타나 유사 이름을 임의 연결하지 않음');
});

test('보험 이름 연결: 공백과 영문 대소문자를 정규화하고, canonical 완전 일치는 별도 저장하지 않는다',()=>{
 assert.equal(normalizeInsuranceName('  ALIce\tKiM\n '),'alicekim');
 assert.equal(normalizeInsuranceName(' 귈 라트 알데흐 '),'귈라트알데흐');
 const rows=[{key:'a',name:' alice kim '},{key:'b',name:' 프 랏 '}];
 assert.deepEqual(insuranceNameMapping(rows,employees,[]),{a:'staff-3',b:'staff-1'});
 assert.deepEqual(insuranceNameChoices(rows,{a:'staff-3',b:'staff-1'},employees,[]),[]);
 const links=[{documentName:' GUILAT ALDEH ',employeeId:'staff-1'}];
 assert.deepEqual(insuranceNameMapping([{key:'a',name:'guilat\taldeh'}],employees,links),{a:'staff-1'});
});

test('보험 이름 연결: 동명이인·canonical/별칭 충돌·서로 다른 저장 연결은 자동 연결하지 않는다',()=>{
 const sameName=[{id:'first',name:'김민수'},{id:'second',name:'김 민수'}];
 assert.deepEqual(insuranceNameMapping([{key:'x',name:'김민수'}],sameName,[]),{x:''});
 assert.deepEqual(insuranceNameMapping([{key:'x',name:'다른직원'}],employees,[{documentName:'다른직원',employeeId:'staff-1'}]),{x:''});
 const conflicting=[{documentName:'문서 이름',employeeId:'staff-1'},{documentName:'문서이름',employeeId:'staff-2'}];
 assert.deepEqual(insuranceNameMapping([{key:'x',name:'문서이름'}],employees,conflicting),{x:''});
 const confirmed=insuranceNameChoices([{key:'x',name:'김민수'}],{x:'first'},sameName,[]);
 assert.equal(confirmed.length,1);assert.equal(confirmed[0].employeeId,'first');
 assert.deepEqual(insuranceNameMapping([{key:'next',name:'김민수'}],sameName,confirmed),{next:'first'},'동명이인도 확인한 선택을 다음 파일에서 재사용');
});

test('보험 이름 연결: 삭제된 직원으로 연결하지 않고, 교체에는 기존 연결 대상 비교값을 보존한다',()=>{
 const links=[{documentName:'문서이름',employeeId:'deleted-staff'}];
 assert.deepEqual(insuranceNameMapping([{key:'x',name:'문서이름'}],employees,links),{x:''});
 const replacement=insuranceNameChoices([{key:'x',name:'문서이름'}],{x:'staff-1'},employees,links);
 assert.equal(replacement[0].expectedEmployeeId,'deleted-staff');
 const current=[{documentName:'귈라트알데흐',employeeId:'staff-1'}];
 const retained=insuranceNameChoices(people,{'row-1':'staff-1','row-2':'staff-2'},employees,current);
 assert.equal(retained.length,1);assert.equal(retained[0].expectedEmployeeId,'staff-1');
 const changed=insuranceNameChoices(people,{'row-1':'staff-2','row-2':'staff-2'},employees,current);
 assert.equal(changed[0].employeeId,'staff-2');assert.equal(changed[0].expectedEmployeeId,'staff-1');
});

test('보험 이름 연결: 해당 없음도 한 번 확인하면 보험·월·새 세션에 걸쳐 재사용한다',()=>{
 const rows=[{key:'a',name:'외부인력'},{key:'b',name:'프랏'}];
 const choices=insuranceNameChoices(rows,{a:'excluded',b:'staff-1'},employees,[]);
 assert.deepEqual(choices,[{documentName:'외부인력',employeeId:'excluded',expectedEmployeeId:null}]);
 const restored=JSON.parse(JSON.stringify(choices)) as InsuranceNameLink[];
 // Four insurance types over two months use different row keys but the same confirmed document name.
 for(let file=0;file<8;file++){
  const row={key:`file-${file}-row-4`,name:' 외부 인력 '};
  assert.deepEqual(insuranceNameMapping([row],employees,restored),{[row.key]:'excluded'});
 }
 assert.deepEqual(insuranceNameMapping([{key:'a',name:'외부인력2'}],employees,restored),{a:''},'유사 이름을 임의 제외하지 않음');
 assert.deepEqual(insuranceNameChoices(rows,{a:'excluded',b:'staff-1'},employees,restored),[{documentName:'외부인력',employeeId:'excluded',expectedEmployeeId:'excluded'}]);
});

test('보험 이름 연결: 미확정·없는 직원 연결은 저장할 선택값을 만들지 못한다',()=>{
 const rows=[{key:'a',name:'외부인력'},{key:'b',name:'프랏'}];
 assert.throws(()=>insuranceNameChoices(rows,{a:'',b:'staff-1'},employees,[]));
 assert.throws(()=>insuranceNameChoices(rows,{b:'staff-1'},employees,[]));
 assert.throws(()=>insuranceNameChoices(rows,{a:'missing-employee',b:'staff-1'},employees,[]));
});

test('보험 이름 연결: 예전 해당 없음은 현재 같은 이름의 직원이나 동명이인을 숨기지 않는다',()=>{
 const rows=[{key:'a',name:'외부 인력'}],links=[{documentName:'외부인력',employeeId:'excluded'}];
 const hired=[...employees,{id:'new-staff',name:'외부인력'}];
 assert.deepEqual(insuranceNameMapping(rows,hired,links),{a:'new-staff'});
 assert.deepEqual(insuranceNameChoices(rows,{a:'new-staff'},hired,links),[{documentName:'외부 인력',employeeId:'new-staff',expectedEmployeeId:'excluded'}]);
 assert.deepEqual(insuranceNameMapping(rows,[...hired,{id:'second-new',name:'외부 인력'}],links),{a:''},'동명이인은 재확인');
 assert.deepEqual(insuranceNameChoices([{key:'a',name:'귈라트알데흐'}],{a:'excluded'},employees,[{documentName:'귈라트알데흐',employeeId:'staff-1'}]),[{documentName:'귈라트알데흐',employeeId:'excluded',expectedEmployeeId:'staff-1'}]);
 const conflict=[{documentName:'외부인력',employeeId:'excluded'},{documentName:'외부 인력',employeeId:'staff-2'}];
 assert.deepEqual(insuranceNameMapping(rows,employees,conflict),{a:''},'제외와 연결이 충돌하면 임의 처리하지 않음');
 assert.throws(()=>insuranceNameChoices(rows,{a:'excluded'},employees,conflict),/중복/);
});

test('보험 이름 연결: 동일 정규화 이름의 중복 선택은 합치고 서로 다른 직원 배정은 거절한다',()=>{
 const rows=[{key:'a',name:'문서 이름'},{key:'b',name:' 문서이름 '}];
 const one=insuranceNameChoices(rows,{a:'staff-1',b:'staff-1'},employees,[]);
 assert.equal(one.length,1);assert.equal(normalizeInsuranceName(one[0].documentName),'문서이름');
 assert.throws(()=>insuranceNameChoices(rows,{a:'staff-1',b:'staff-2'},employees,[]));
 assert.equal(insuranceNameChoices(rows,{a:'excluded',b:'excluded'},employees,[]).length,1);
 assert.throws(()=>insuranceNameChoices(rows,{a:'excluded',b:'staff-1'},employees,[]),/같은 문서 이름/);
 assert.throws(()=>insuranceNameChoices(rows,{a:'staff-1',b:'excluded'},employees,[]),/같은 문서 이름/);
 const originalLinks=[{documentName:'기존 별칭',employeeId:'staff-2'}];
 const snapshot=JSON.stringify(originalLinks),rowSnapshot=JSON.stringify(rows);
 insuranceNameMapping(rows,employees,originalLinks);
 insuranceNameChoices(rows,{a:'staff-1',b:'staff-1'},employees,originalLinks);
 assert.equal(JSON.stringify(originalLinks),snapshot);assert.equal(JSON.stringify(rows),rowSnapshot);
});
