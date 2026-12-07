import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
const tests = readdirSync(new URL("../tests/", import.meta.url)).filter(name => name.endsWith(".test.ts")).map(name => `tests/${name}`);
const result = spawnSync(process.execPath, ["--experimental-strip-types", "--test", ...tests], { stdio: "inherit" });
process.exit(result.status ?? 1);
