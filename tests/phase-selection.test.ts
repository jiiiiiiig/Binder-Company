import assert from "node:assert/strict";
import { closestPeriodIndex } from "../app/phase-selection.ts";

const periods = [
  { start: "2026-09", end: "2026-12" },
  { start: "2027-01", end: "2027-12" },
];

assert.equal(closestPeriodIndex(periods, "2026-08"), 0, "첫 연차 직전이면 첫 연차를 선택한다");
assert.equal(closestPeriodIndex(periods, "2026-10"), 0, "현재 월을 포함한 연차를 선택한다");
assert.equal(closestPeriodIndex(periods, "2027-06"), 1, "두 번째 연차 기간이면 두 번째 연차를 선택한다");
assert.equal(closestPeriodIndex(periods, "2028-02"), 1, "모든 연차가 지났으면 가장 가까운 마지막 연차를 선택한다");
assert.equal(closestPeriodIndex([], "2026-08"), 0, "연차가 없으면 안전하게 0을 반환한다");

console.log("phase-selection tests passed");
