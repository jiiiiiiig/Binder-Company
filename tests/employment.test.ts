import assert from "node:assert/strict";
import {isActiveEmploymentMonth,migrateEmploymentDepartureMonths,needsEmploymentDepartureMigration,shiftMonth} from "../app/employment.ts";

assert.equal(shiftMonth("2026-12",1),"2027-01");
assert.equal(shiftMonth("2026-01",-1),"2025-12");
assert.equal(isActiveEmploymentMonth({joined:"2026-01",left:"2026-08"},"2026-07"),true);
assert.equal(isActiveEmploymentMonth({joined:"2026-01",left:"2026-08"},"2026-08"),false);
assert.equal(isActiveEmploymentMonth({joined:"2026-08",left:null},"2026-07"),false);

const legacy={employees:[{id:"E1",joined:"2026-01",left:"2026-07",salaries:{"2026-01":5000,"2026-06":5200} as Record<string,number>}],settings:{}};
const migrated=migrateEmploymentDepartureMonths(legacy);
assert.equal(migrated.migratedCount,1);
assert.equal(migrated.data.employees[0].left,"2026-08");
assert.equal(migrated.data.employees[0].salaries["2026-07"],5200);
assert.equal(migrated.data.employees[0].salaries["2026-07"]*1000,5_200_000);
assert.equal(needsEmploymentDepartureMigration(migrated.data),false);
assert.deepEqual(migrateEmploymentDepartureMonths(migrated.data),{data:migrated.data,migratedCount:0});

console.log("employment tests passed");
