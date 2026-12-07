import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {makeDemoSchema,makeDemoSeed,contentDigest} from './demo-bootstrap.mjs';
const directory=resolve('work/prepared-demo');await mkdir(directory,{recursive:true});
const schema=await makeDemoSchema(),seed=makeDemoSeed();
await writeFile(resolve(directory,'001-fresh-demo-schema.sql'),schema);await writeFile(resolve(directory,'002-synthetic-demo-seed.sql'),seed);
const manifest={schemaSha256:contentDigest(schema),seedSha256:contentDigest(seed),operations:{freshSchema:true,syntheticSeed:true,existingDatabaseChanges:false,deleteOrReset:false,authUsers:5,syntheticEmployeeRows:1,syntheticProjects:1,syntheticContracts:1,syntheticEvidenceFiles:1},networkRequestsPerformed:false,approvalRequired:true};
await writeFile(resolve(directory,'PREPARATION.json'),JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({demoPackagePrepared:true,networkRequestsPerformed:false,...manifest}));
