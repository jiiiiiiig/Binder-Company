import assert from "node:assert/strict";
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {focusYearScrollLeft,monthsInRange,timelineMonths,validateTimelineStartYear} from "../app/timeline.ts";

const months=timelineMonths(2026);
assert.equal(months[0],"2024-01");
assert.equal(months[23],"2025-12");
assert.equal(months[24],"2026-01");
assert.equal(months.at(-1),"2028-12");
assert.equal(focusYearScrollLeft(months,[140,...Array(60).fill(80)],1,2026),1920);
assert.deepEqual(monthsInRange("2025-07","2026-06"),[
  "2025-07","2025-08","2025-09","2025-10","2025-11","2025-12",
  "2026-01","2026-02","2026-03","2026-04","2026-05","2026-06",
]);
console.log("timeline tests passed");
test('a 2026 company starts its visible calendar in January2026 without changing historical period calculations',()=>{
 const ss=timelineMonths(2026,2026);assert.equal(ss[0],'2026-01');assert.equal(ss.at(-1),'2030-12');assert.equal(ss.length,60);assert.ok(ss.every(month=>month>='2026-01'));
 assert.equal(focusYearScrollLeft(ss,[140,...Array(60).fill(80)],1,2026),0);
 assert.deepEqual(monthsInRange('2025-12','2026-02'),['2025-12','2026-01','2026-02']);
 assert.equal(timelineMonths(2026)[0],'2024-01');
});
test('missing or invalid company calendar settings stop instead of inventing a year',()=>{
 assert.equal(validateTimelineStartYear('2026'),2026);assert.equal(validateTimelineStartYear(2026),2026);
 for(const value of [undefined,null,'',2023,2026.1,NaN,'2026-01',true])assert.throws(()=>validateTimelineStartYear(value));
});
test('handoff calendar defaults are explicit without importing company targets',()=>{
 const registry=JSON.parse(readFileSync('config/environment-targets.json','utf8')),companies=JSON.parse(readFileSync('config/company-targets.json','utf8'));
 assert.equal(registry.demo.timelineStartYear,2026);assert.equal(registry.production.timelineStartYear,2024);assert.deepEqual(companies.production,{});
});
