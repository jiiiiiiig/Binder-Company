import assert from "node:assert/strict";
// @ts-ignore Node's type-stripping test runner loads this TypeScript module directly.
import {applyPatches, diffData, findConflicts, valueAt} from "../app/collaboration.ts";

const base = {
  employees:[
    {id:"A1", name:"김", salaries:{"2026-01":100, "2026-02":100}},
    {id:"A2", name:"이", salaries:{"2026-01":200, "2026-02":200}},
  ],
  projects:[{id:"P1", alias:"과제", phases:[{label:"1차년도", cashBudget:1000}]}],
};

const userA = structuredClone(base);
userA.employees[0].salaries["2026-01"] = 110;
const userB = structuredClone(base);
userB.employees[1].salaries["2026-02"] = 220;
const aPatch = diffData(base, userA);
const bPatch = diffData(base, userB);
assert.equal(findConflicts(aPatch, bPatch).length, 0, "서로 다른 직원·월 수정은 충돌하지 않아야 함");
assert.deepEqual(applyPatches(userA, bPatch), {
  ...userA,
  employees:[userA.employees[0], userB.employees[1]],
}, "서로 다른 수정은 모두 병합되어야 함");

const sameCell = structuredClone(base);
sameCell.employees[0].salaries["2026-01"] = 120;
assert.equal(findConflicts(aPatch, diffData(base, sameCell)).length, 1, "같은 급여 칸 수정은 충돌해야 함");

const differentMonth = structuredClone(base);
differentMonth.employees[0].salaries["2026-02"] = 130;
assert.equal(findConflicts(aPatch, diffData(base, differentMonth)).length, 0, "같은 직원의 다른 월은 병합되어야 함");

const added = structuredClone(base);
added.employees.push({id:"A3", name:"박", salaries:{"2026-01":300, "2026-02":300}});
const addedResult = applyPatches(base, diffData(base, added));
assert.equal(addedResult.employees.length, 3, "직원 추가가 유지되어야 함");
assert.equal(addedResult.employees[2].id, "A3");

const phaseChange = structuredClone(base);
phaseChange.projects[0].phases[0].cashBudget = 1500;
const phasePatches = diffData(base, phaseChange);
assert.equal(valueAt(phaseChange, phasePatches[0].path), 1500, "연차 예산 경로를 정확히 읽어야 함");
assert.deepEqual(applyPatches(base, phasePatches), phaseChange, "연차 예산 변경을 적용해야 함");

console.log("collaboration merge tests passed");

// Applying later edits to a newly added item must preserve both the caller's
// workspace and the earlier patch object, even though only one workspace copy is made.
const supplied={id:'new',nested:{amount:1}};
const original={items:[] as typeof supplied[],history:[{detail:'keep'}]};
const composed=applyPatches(original,[
 {path:[{type:'property',key:'items'},{type:'key',key:'id',value:'new'}],before:undefined,after:supplied},
 {path:[{type:'property',key:'items'},{type:'key',key:'id',value:'new'},{type:'property',key:'nested'},{type:'property',key:'amount'}],before:1,after:2},
]);
assert.equal(composed.items[0].nested.amount,2);
assert.equal(supplied.nested.amount,1);
assert.equal(original.items.length,0);
composed.history[0].detail='changed';
assert.equal(original.history[0].detail,'keep');
