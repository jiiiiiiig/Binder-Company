/** A new company chooses its production collection policy explicitly. */
export function workerObservability(target,siteId,policies={}){
 if(['local','demo','preview'].includes(target))return {enabled:false};
 if(target!=='production'||!siteId||typeof policies[siteId]?.enabled!=='boolean')throw new Error('Company logging policy required');
 const value=policies[siteId];
 if(!value.enabled)return {enabled:false};
 if(typeof value.persist!=='boolean'||typeof value.invocationLogs!=='boolean'||typeof value.sampling!=='number'||value.sampling<0||value.sampling>1)throw new Error('Company logging policy incomplete');
 return {enabled:true,logs:{enabled:true,head_sampling_rate:value.sampling,invocation_logs:value.invocationLogs,persist:value.persist},traces:{enabled:false}};
}
