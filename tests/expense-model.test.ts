import assert from "node:assert/strict";
import {categoriesFor,categoryForStandard,ceilToTwoDecimals,combinedExecution,hasDirectIndirectSplit,laborAmountFromSalary,lineBelongsToPhase,payrollCoverageFromSalary,truncateToThousand} from "../app/expense-model.ts";

assert.deepEqual(categoriesFor("innovation").map(item=>item.name),["인건비","연구시설장비비","연구재료비","연구활동비","연구수당","간접비"]);
assert.deepEqual(categoriesFor("environment").map(item=>item.name),["인건비","운영비","여비","업무추진비","무형자산"]);
assert.deepEqual(categoriesFor("startup").map(item=>item.name),["재료비","외주용역비","기계장치","무형자산","인건비","지급수수료","여비","교육훈련비","광고선전비"]);
assert.equal(hasDirectIndirectSplit("innovation"),true);
assert.equal(hasDirectIndirectSplit("environment"),false);
assert.equal(hasDirectIndirectSplit("startup"),false);
assert.equal(categoriesFor("innovation").find(item=>item.key==="labor")?.inkind,true);
assert.equal(categoriesFor("innovation").find(item=>item.key==="materials")?.inkind,false);
assert.equal(categoryForStandard("activities","environment"),"operating");
assert.equal(categoryForStandard("allowance","environment"),"operating");
assert.equal(categoryForStandard("advertising","environment"),"promotion");
assert.equal(categoryForStandard("machinery","innovation"),"equipment");
assert.equal(categoryForStandard("operating","innovation"),"activities");
assert.equal(categoryForStandard("equipment","startup"),"machinery");
assert.equal(categoryForStandard("activities","startup"),"fees");
assert.equal(categoryForStandard("travel","startup"),"travel");
assert.equal(lineBelongsToPhase("phase-1","phase-1","phase-1"),true);
assert.equal(lineBelongsToPhase("phase-1","phase-2","phase-1"),false);
assert.equal(lineBelongsToPhase(undefined,"phase-1","phase-1"),true);
assert.equal(lineBelongsToPhase(undefined,"phase-2","phase-1"),false);
assert.equal(ceilToTwoDecimals(32.45),32.45);
assert.equal(ceilToTwoDecimals(10.05),10.05);
assert.equal(ceilToTwoDecimals(32.4500000001),32.46);
assert.equal(ceilToTwoDecimals(10.0500000001),10.06);
assert.equal(truncateToThousand(236890),236000);
assert.equal(truncateToThousand(236000),236000);
assert.equal(laborAmountFromSalary(4_884,100,true),5_372_000);
assert.equal(laborAmountFromSalary(7_663,10.05,false),770_000);
assert.deepEqual(payrollCoverageFromSalary(5_000,[
  {kind:"cash",participationRate:30},
  {kind:"inkind",participationRate:20},
]),{cash:1_500,inkind:1_000,uncovered:2_500});
assert.deepEqual(payrollCoverageFromSalary(5_000,[
  {kind:"cash",participationRate:95},
]),{cash:4_750,inkind:0,uncovered:250});
const employeeA=payrollCoverageFromSalary(5_000,[{kind:"cash",participationRate:100}]);
const employeeB=payrollCoverageFromSalary(4_000,[{kind:"cash",participationRate:75}]);
assert.equal(employeeA.uncovered+employeeB.uncovered,1_000);
assert.deepEqual(combinedExecution(20_000_000,30_000_000,100_000_000),{executed:50_000_000,rate:50});
console.log("expense model tests passed");
