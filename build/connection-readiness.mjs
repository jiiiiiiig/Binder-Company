const fail=()=>{throw new Error('Readiness probe configuration rejected');};
export function validateReadinessProbe(input,registry){
 const {environment,projectRef,publishableKey,review,migrationSha256}=input;
 if(!['demo','production'].includes(environment)||!/^[a-z0-9]{20}$/.test(projectRef||'')||registry?.[environment]?.projectRef!==projectRef||!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(publishableKey||''))fail();
 if(registry?.demo?.projectRef===registry?.production?.projectRef)fail();
 if(review?.installed!==true||review.definitionVerified!==true||review.environment!==environment||review.projectRef!==projectRef||review.signature!=='public.binder_connection_health_v1()'||!/^[a-f0-9]{64}$/.test(migrationSha256||'')||review.migrationSha256!==migrationSha256)fail();
 return {environment,projectRef,publishableKey};
}
export async function checkConnectionReadiness(input,registry,transport=fetch){
 const config=validateReadinessProbe(input,registry),started=performance.now();
 const result={environment:config.environment,service:'data-api',ready:false,status:null,code:'NETWORK_ERROR'};
 try{
  const response=await transport('https://'+config.projectRef+'.supabase.co/rest/v1/rpc/binder_connection_health_v1',{
   method:'POST',redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(8000),
   headers:{apikey:config.publishableKey,'Content-Type':'application/json'},body:'{}',
  });
  result.status=response.status;
  if(Number(response.headers.get('content-length'))>1024){await response.body?.cancel();throw 0;}
  const reader=response.body?.getReader(),decoder=new TextDecoder();let body='',length=0;
  if(!reader)throw 0;
  try{for(;;){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>1024)throw 0;body+=decoder.decode(part.value,{stream:true});}body+=decoder.decode();}finally{await reader.cancel();}
  let parsed;try{parsed=JSON.parse(body);}catch{throw 0;}body='';
  if(!response.ok){result.code=/^PGRST[0-9X]{3}$/.test(parsed?.code||'')?parsed.code:'HTTP_ERROR';}
  else if(parsed?.ready===true&&parsed.schemaVersion===1&&Object.keys(parsed).sort().join('|')==='ready|schemaVersion'){result.ready=true;result.code='OK';}
  else result.code='UNEXPECTED_RESPONSE';
 }catch(error){result.code=['AbortError','TimeoutError'].includes(error?.name)?'TIMEOUT':result.status===null?'NETWORK_ERROR':'UNEXPECTED_RESPONSE';}
 return {...result,durationMs:Math.round(performance.now()-started),checkedAt:new Date().toISOString(),applicationRowsRequested:false,valuesWithheld:true};
}
