import assert from "node:assert/strict";
import {allocationKindForMonth,allocationKindForPhase,migrateParticipationRanges,participationRateForMonth} from "../app/participation.ts";

const phases=[{id:"phase-1",start:"2026-01",end:"2026-09"},{id:"phase-2",start:"2027-01",end:"2027-12"}];
const allocation={kind:"현금" as const,phaseKinds:{"phase-1":"현물" as const,"phase-2":"미참여" as const},rates:{"2026-09":100,"2026-10":100,"2027-01":100}};
assert.equal(allocationKindForPhase(allocation,"phase-1"),"현물");
assert.equal(allocationKindForPhase(allocation,"phase-2"),"미참여");
assert.equal(allocationKindForMonth(allocation,{start:"2026-01",end:"2027-12",phases},"2026-09"),"현물");
assert.equal(participationRateForMonth(allocation,{start:"2026-01",end:"2026-09",phases},"2026-10"),0);
assert.equal(participationRateForMonth(allocation,{start:"2026-01",end:"2027-12",phases},"2026-10"),0);
assert.equal(participationRateForMonth({...allocation,youthNew:true},{start:"2026-01",end:"2027-12",phases},"2026-10"),0);

const mixedAllocation={kind:"현금" as const,phaseKinds:{"phase-1":"MIX" as const},monthKinds:{"2026-01":"현금" as const,"2026-02":"현물" as const},rates:{"2026-01":30,"2026-02":40,"2026-03":50}};
assert.equal(allocationKindForPhase(mixedAllocation,"phase-1"),"MIX");
assert.equal(allocationKindForMonth(mixedAllocation,{start:"2026-01",end:"2026-09",phases},"2026-01"),"현금");
assert.equal(allocationKindForMonth(mixedAllocation,{start:"2026-01",end:"2026-09",phases},"2026-02"),"현물");
assert.equal(allocationKindForMonth(mixedAllocation,{start:"2026-01",end:"2026-09",phases},"2026-03"),"현금");
assert.equal(participationRateForMonth(mixedAllocation,{start:"2026-01",end:"2026-09",phases},"2026-02"),40);
const mixedAmounts={"2026-01":1_000,"2026-02":2_000,"2026-03":3_000},mixedTotals=Object.entries(mixedAmounts).reduce((total,[month,amount])=>{const kind=allocationKindForMonth(mixedAllocation,{start:"2026-01",end:"2026-09",phases},month);total[kind==="현금"?"cash":"inkind"]+=amount;return total},{cash:0,inkind:0});
assert.deepEqual({...mixedTotals,total:mixedTotals.cash+mixedTotals.inkind},{cash:4_000,inkind:2_000,total:6_000});

const migrated=migrateParticipationRanges({projects:[{start:"2026-01",end:"2026-09",phases,allocations:[allocation]}],settings:{}});
assert.equal(migrated.clearedCount,2);
assert.equal(migrated.data.projects[0].allocations[0].rates["2026-10"],0);
assert.equal(migrated.data.projects[0].allocations[0].rates["2027-01"],0);
assert.equal(migrateParticipationRanges(migrated.data).clearedCount,0);

const futureRate=100,networkRate=participationRateForMonth(allocation,{start:"2026-01",end:"2026-09",phases},"2026-10");
assert.equal(futureRate+networkRate,100);
console.log("participation tests passed");
