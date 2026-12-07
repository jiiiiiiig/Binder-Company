import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {checkConnectionReadiness} from '../build/connection-readiness.mjs';
try{
 const args=process.argv.slice(2),options={};if(args.length!==4)throw 0;
 for(let i=0;i<args.length;i+=2){if(!['--environment','--review'].includes(args[i])||options[args[i]])throw 0;options[args[i]]=args[i+1];}
 const environment=options['--environment'],registry=JSON.parse(await readFile('config/environment-targets.json','utf8'));
 const review=JSON.parse(await readFile(options['--review'],'utf8'));
 const migration=await readFile('supabase/migrations/20261109_connection_health.sql','utf8');
 const result=await checkConnectionReadiness({environment,projectRef:registry[environment]?.projectRef,publishableKey:process.env.BINDER_SUPABASE_PUBLISHABLE_KEY,review,migrationSha256:createHash('sha256').update(migration).digest('hex')},registry);
 console.log(JSON.stringify(result));if(!result.ready)process.exitCode=1;
}catch{console.log(JSON.stringify({ready:false,code:'READINESS_PROBE_NOT_CONFIGURED',valuesWithheld:true}));process.exitCode=1;}
