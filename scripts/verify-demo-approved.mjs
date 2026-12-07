import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {validateEnvironment} from '../app/environment.mjs';
import {pendingReviews} from '../build/deployment-policy.mjs';
import {verifyDemoBoundary,DEMO_USERS} from './demo-boundary-probe.mjs';
try{
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.BINDER_APPROVED_DEMO_PROBE!=='demo'||process.env.BINDER_ENVIRONMENT!=='demo')throw new Error('Explicit demo probe approval required');
 const registry=JSON.parse(await readFile('config/environment-targets.json','utf8')),ready=JSON.parse(await readFile('config/demo-readiness.json','utf8'));
 const manifest=JSON.parse(await readFile('dist/server/binder-release.json','utf8'));
 const config=validateEnvironment({target:'demo',origin:process.env.BINDER_APP_ORIGIN,supabaseUrl:process.env.BINDER_SUPABASE_URL,publishableKey:process.env.BINDER_SUPABASE_PUBLISHABLE_KEY,sourceCommit:manifest.sourceCommit,sourceTree:manifest.sourceTree},registry);
 if(pendingReviews('demo',config,ready,{}).length||!manifest.releaseReady)throw new Error('Approved new synthetic project receipt required');
 const users=Object.fromEntries(DEMO_USERS.map(role=>[role,{email:`binder-${role}@demo.invalid`,password:process.env[`BINDER_DEMO_${role.toUpperCase()}_PASSWORD`]}]));
 const fixture=JSON.parse(await readFile('work/demo-fixture-receipt.json','utf8'));
 const receipt=await verifyDemoBoundary({config,users,fixture,expected:manifest});receipt.githubRunId=process.env.GITHUB_RUN_ID;
 await mkdir('work',{recursive:true});await writeFile('work/demo-receipt.json',JSON.stringify(receipt,null,2)+'\n');
 console.log(JSON.stringify({demoSecurityVerified:true,checks:receipt.checks.length,sourceCommit:receipt.sourceCommit,sourceTree:receipt.sourceTree}));
}catch{console.error('Demo verification blocked or failed; response bodies, identities and credentials withheld');process.exit(1);}
