import {createHash} from 'node:crypto';
import {loadCompanyTarget} from '../build/company-targets.mjs';
export const DEMO_USERS=['owner','editor','viewer','outsider','unverified'];
export function validateDemoProbeInputs({config,users,fixture}){
 if(config.target!=='demo'||!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(config.supabaseUrl)||!config.origin?.startsWith('https://'))throw new Error('Only the pinned new demo can be probed');
 if(DEMO_USERS.some(role=>users?.[role]?.email!==`binder-${role}@demo.invalid`||!users[role].password))throw new Error('Dedicated synthetic demo accounts required');
 if(!/^[a-f0-9-]{36}$/.test(fixture?.attachmentId||'')||!/^finance\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.png$/.test(fixture?.path||'')||!/^[-a-f0-9]{64}$/.test(fixture?.checksum||'')||fixture.origin!=='binder-synthetic-v1')throw new Error('Synthetic evidence receipt required');
}
export async function verifyDemoBoundary({config,users,fixture,expected,transport=fetch}) {
 validateDemoProbeInputs({config,users,fixture});
 return verifyBoundary({config,users,fixture,expected,transport},{environment:'demo',verifyVersion:true,contractId:'SYNTHETIC_CONTRACT'});
}
/** Initial-company fixtures only. This cannot target the existing primary company. */
export async function verifyFreshCompanyBoundary({config,users,fixture,transport=fetch,root=process.cwd()}){
 const site=await loadCompanyTarget(root,config.siteId,'production');
 if(site.primary||config.target!=='production'||config.origin!==site.entry.origin||config.supabaseUrl!=='https://'+site.entry.projectRef+'.supabase.co'||fixture?.projectRef!==site.entry.projectRef||fixture.origin!=='binder-company-fixture-v1'||fixture.freshOnly!==true||!/^[a-f0-9-]{36}$/.test(fixture.runId||''))throw Error('Fresh company fixture scope rejected');
 if(DEMO_USERS.some(role=>users?.[role]?.email!==`binder-${role}.${fixture.runId}@company-probe.invalid`||typeof users[role].password!=='string'||users[role].password.length<32))throw Error('Disposable company identities required');
 if(fixture.contractId!=='BINDER_PROBE_'+fixture.runId||!/^[a-f0-9-]{36}$/.test(fixture.attachmentId||'')||fixture.path!==`finance/${fixture.runId}/${fixture.attachmentId}.png`||!/^[a-f0-9]{64}$/.test(fixture.checksum||''))throw Error('Disposable company file required');
 return verifyBoundary({config,users,fixture,transport},{environment:'production',siteId:site.siteId,verifyVersion:false,contractId:fixture.contractId});
}
async function verifyBoundary({config,users,fixture,expected,transport},mode){
 const allowed=new Set([config.supabaseUrl,config.origin]),checks=[];
 async function request(url,options={}){
  if(!allowed.has(new URL(url).origin))throw new Error('Probe origin rejected');
  const response=await transport(url,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(response.url&&!allowed.has(new URL(response.url).origin))throw new Error('Probe redirected outside approved origins');
  return response;
 }
 const headers=token=>({'apikey':config.publishableKey,'Content-Type':'application/json',...(token?{'Authorization':`Bearer ${token}`}:{})});
 const api=(path,token,method='GET',body)=>request(config.supabaseUrl+path,{method,headers:{...headers(token),...(method==='PATCH'?{'Prefer':'return=representation'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 async function json(response){try{return await response.json();}catch{throw new Error('Unexpected demo response shape');}}
 function ok(condition,name){if(!condition)throw new Error(`Demo security check failed: ${name}`);checks.push(name);}
 async function denied(response,name,emptyAllowed=false){
  if([401,403].includes(response.status)){checks.push(name);return;}
  const value=response.status===200&&emptyAllowed?await json(response):null;
  ok(Array.isArray(value)&&value.length===0,name);
 }
 if(mode.verifyVersion){
 const release=await request(config.origin+'/__binder/release');const version=await json(release);
 ok(release.ok&&version.environment==='demo'&&version.sourceCommit===expected.sourceCommit&&version.sourceTree===expected.sourceTree,'deployed-version');
 for(const key of ['templateSha256','migrationSetSha256'])if(expected[key])ok(version[key]===expected[key],`deployed-${key}`);
 ok(release.headers.get('cache-control')?.includes('no-store')&&release.headers.get('content-security-policy')?.includes(config.supabaseUrl),'deployed-headers');
 }
 const tokens={};
 for(const role of DEMO_USERS){const response=await api('/auth/v1/token?grant_type=password',null,'POST',users[role]);
  if(role==='unverified'){ok([400,401,403].includes(response.status),'unverified-login-denied');continue;}
  const value=await json(response);ok(response.ok&&typeof value.access_token==='string',`synthetic-${role}-login`);tokens[role]=value.access_token;
 }
 const ownerState=await api('/rest/v1/app_state?select=id&limit=1',tokens.owner);const ownerRows=await json(ownerState);
 ok(ownerState.ok&&Array.isArray(ownerRows)&&ownerRows.length===1&&ownerRows[0].id===1,'synthetic-app-row-present');
 for(const role of ['owner','editor','viewer']){
  const response=await api('/rest/v1/rpc/binder_finance_role',tokens[role],'POST',{});ok(response.ok&&await json(response)===role,`database-${role}-role`);
  const snapshotResponse=await api('/rest/v1/rpc/binder_finance_snapshot',tokens[role],'POST',{});const snapshot=await json(snapshotResponse);
  ok(snapshotResponse.ok&&snapshot.role===role&&snapshot.data?.contracts?.some(contract=>contract.id===mode.contractId),`${role}-synthetic-finance-read`);
 }
 const financeRowsResponse=await api('/rest/v1/finance_state?select=id&limit=1',tokens.owner);const financeRows=await json(financeRowsResponse);
 ok(financeRowsResponse.ok&&Array.isArray(financeRows)&&financeRows.length===1&&financeRows[0].id===1,'synthetic-finance-row-present');
 const viewerEmail=encodeURIComponent(users.viewer.email);
 const targetResponse=await api('/rest/v1/authorized_users?select=email,role&email=eq.'+viewerEmail,tokens.owner);const targetRows=await json(targetResponse);
 ok(targetResponse.ok&&Array.isArray(targetRows)&&targetRows.length===1&&targetRows[0].email===users.viewer.email&&targetRows[0].role==='viewer','existing-privilege-probe-target');
 for(const role of [null,'outsider']){
  await denied(await api('/rest/v1/app_state?select=id&limit=1',role?tokens[role]:null),`${role||'anonymous'}-direct-row-denied`,true);
  await denied(await api('/rest/v1/rpc/binder_finance_snapshot',role?tokens[role]:null,'POST',{}),`${role||'anonymous'}-rpc-denied`);
  await denied(await api('/rest/v1/finance_state?select=id&limit=1',role?tokens[role]:null),`${role||'anonymous'}-direct-finance-row-denied`,true);
 }
 await denied(await api('/rest/v1/app_state?id=eq.1&select=id',tokens.viewer,'PATCH',{updated_at:'2000-01-01T00:00:00Z'}),'viewer-existing-row-write-denied',true);
 await denied(await api('/rest/v1/finance_state?id=eq.1&select=id',tokens.viewer,'PATCH',{revision:2147483000}),'viewer-existing-finance-write-denied',true);
 for(const role of ['viewer','editor'])await denied(await api('/rest/v1/authorized_users?email=eq.'+viewerEmail+'&select=email',tokens[role],'PATCH',{role:'admin',active:true}),`${role}-privilege-escalation-denied`,true);
 const recordResponse=await api('/rest/v1/rpc/binder_finance_download',tokens.owner,'POST',{p_id:fixture.attachmentId});const record=await json(recordResponse);
 ok(recordResponse.ok&&record.path===fixture.path&&record.checksum===fixture.checksum&&record.mimeType==='image/png','synthetic-attachment-metadata');
 const bucket='finance-evidence';const objectPath=`/storage/v1/object/${bucket}/${fixture.path}`;
 for(const role of ['owner','viewer']){
  const response=await api(objectPath,tokens[role]);ok(response.ok,`${role}-private-fixture-read`);
  const bytes=Buffer.from(await response.arrayBuffer());ok(createHash('sha256').update(bytes).digest('hex')===fixture.checksum,`${role}-fixture-digest`);
 }
 for(const role of [null,'outsider']){
  const response=await api(objectPath,role?tokens[role]:null);ok([400,401,403,404].includes(response.status),`${role||'anonymous'}-guessed-private-path-denied`);
  await denied(await api(`/storage/v1/object/list/${bucket}`,role?tokens[role]:null,'POST',{prefix:'finance/',limit:1}),`${role||'anonymous'}-storage-list-denied`,true);
 }
 const publicObject=await api(`/storage/v1/object/public/${bucket}/${fixture.path}`,null);ok([400,401,403,404].includes(publicObject.status),'public-object-url-denied');
 return {environment:mode.environment,...(mode.siteId?{siteId:mode.siteId}:{}),...(expected?{sourceCommit:expected.sourceCommit,sourceTree:expected.sourceTree,templateSha256:expected.templateSha256,migrationSetSha256:expected.migrationSetSha256}:{}),versionVerified:mode.verifyVersion,authorizationVerified:true,storageVerified:true,verified:true,checks};
}
