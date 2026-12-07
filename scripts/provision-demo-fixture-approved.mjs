import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {validateEnvironment} from '../app/environment.mjs';
import {pendingReviews} from '../build/deployment-policy.mjs';
import {createHash} from 'node:crypto';
try{
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.BINDER_APPROVED_DEMO_FIXTURE!=='demo'||process.env.BINDER_ENVIRONMENT!=='demo')throw new Error('Explicit new demo fixture approval required');
 const registry=JSON.parse(await readFile('config/environment-targets.json','utf8')),ready=JSON.parse(await readFile('config/demo-readiness.json','utf8')),manifest=JSON.parse(await readFile('dist/server/binder-release.json','utf8'));
 const config=validateEnvironment({target:'demo',origin:process.env.BINDER_APP_ORIGIN,supabaseUrl:process.env.BINDER_SUPABASE_URL,publishableKey:process.env.BINDER_SUPABASE_PUBLISHABLE_KEY,sourceCommit:manifest.sourceCommit,sourceTree:manifest.sourceTree},registry);
 if(pendingReviews('demo',config,ready,{}).length||!manifest.releaseReady||!process.env.BINDER_DEMO_OWNER_PASSWORD)throw new Error('Pinned reviewed demo required');
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=','base64'),checksum=createHash('sha256').update(bytes).digest('hex');
 let token;
 async function request(path,method='POST',body,raw=false){
  const url=new URL(path,config.supabaseUrl);if(url.origin!==config.supabaseUrl)throw new Error('Demo fixture origin rejected');
  const response=await fetch(url,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{apikey:config.publishableKey,'Content-Type':raw?'image/png':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:raw?body:JSON.stringify(body)})});
  if(!response.ok)throw new Error('Demo fixture request failed');return raw?null:response.json();
 }
 const login=await request('/auth/v1/token?grant_type=password','POST',{email:'binder-owner@demo.invalid',password:process.env.BINDER_DEMO_OWNER_PASSWORD});token=login.access_token;if(!token)throw new Error('Synthetic owner login failed');
 if(await request('/rest/v1/rpc/binder_is_access_owner','POST',{})!==true)throw new Error('Verified demo owner required');
 const existing=await request('/rest/v1/finance_attachments?select=id,path,checksum,status&entity_id=eq.SYNTHETIC_CONTRACT&checksum=eq.'+checksum+'','GET');
 if(!Array.isArray(existing)||existing.length>1)throw new Error('Ambiguous synthetic fixture state');
 let record=existing[0];
 if(record){if(record.status!=='active'||record.checksum!==checksum)throw new Error('Interrupted or changed fixture requires separate review');}
 else{
  record=await request('/rest/v1/rpc/binder_finance_prepare_upload','POST',{p_entity_type:'contract',p_entity_id:'SYNTHETIC_CONTRACT',p_document_type:'계약서',p_file_name:'검토용 증빙.png',p_mime_type:'image/png',p_size:bytes.length,p_checksum:checksum,p_previous_id:null});
  if(!/^[a-f0-9-]{36}$/.test(record.id||'')||!/^finance\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.png$/.test(record.path||''))throw new Error('Unexpected upload target');
  await request('/storage/v1/object/finance-evidence/'+record.path,'POST',bytes,true);record=await request('/rest/v1/rpc/binder_finance_finalize_upload','POST',{p_id:record.id});
  if(record.status!=='active')throw new Error('Synthetic fixture finalization failed');
 }
 await mkdir('work',{recursive:true});await writeFile('work/demo-fixture-receipt.json',JSON.stringify({origin:'binder-synthetic-v1',attachmentId:record.id,path:record.path,checksum},null,2)+'\n');
 console.log(JSON.stringify({syntheticDemoFixtureReady:true,reused:existing.length===1,files:1}));
}catch{console.error('Demo fixture provisioning blocked or failed; credentials, response bodies and object contents withheld');process.exit(1);}
