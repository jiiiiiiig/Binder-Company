import test from 'node:test';import assert from 'node:assert/strict';import {allocateEmployeeNumber} from '../app/employee-number.ts';
test('new company employee numbers start at1 and advance without modifying existing records',()=>{
 const initial={employees:[] as {id:string}[],settings:{nextEmployeeNumber:1}};const first=allocateEmployeeNumber(initial);assert.deepEqual(first,{id:'1',nextEmployeeNumber:2});assert.deepEqual(initial,{employees:[],settings:{nextEmployeeNumber:1}});
 const second=allocateEmployeeNumber({employees:[{id:first.id}],settings:{nextEmployeeNumber:first.nextEmployeeNumber}});assert.equal(second.id,'2');
});
test('legacy and zero-padded IDs reserve their number without being renamed',()=>{
 const employees=[{id:'A001'},{id:'A009'},{id:'0003'}],before=structuredClone(employees);assert.equal(allocateEmployeeNumber({employees}).id,'10');assert.deepEqual(employees,before);
 assert.equal(allocateEmployeeNumber({employees:[{id:'1'},{id:'12'},{id:'2'}]}).id,'13');
});
test('deleted employees, insurance references, saved history and queued clicks cannot reuse a number',()=>{
 assert.equal(allocateEmployeeNumber({employees:[],settings:{nextEmployeeNumber:15}}).id,'15');
 assert.equal(allocateEmployeeNumber({employees:[]},['A020']).id,'21');
 assert.equal(allocateEmployeeNumber({employees:[],history:[{target:'employee:25'}]}).id,'26');
 assert.equal(allocateEmployeeNumber({employees:[],history:[{revisions:[{group:'labor-person',itemId:'30'}]}]}).id,'31');
 assert.equal(allocateEmployeeNumber({employees:[],projects:[{allocations:[{employeeId:'40'}]}]}).id,'41');
 assert.equal(allocateEmployeeNumber({employees:[]},[],2).id,'2');
});
test('invalid persisted counters and unsafe integers fail without silently resetting numbering',()=>{
 for(const value of [0,-1,1.5,NaN,Number.MAX_SAFE_INTEGER])assert.throws(()=>allocateEmployeeNumber({employees:[],settings:{nextEmployeeNumber:value}}));
 assert.throws(()=>allocateEmployeeNumber({employees:[{id:'99999999999999999999'}]}));
});
