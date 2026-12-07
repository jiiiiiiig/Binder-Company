type Version={id:string;version:number};
/** Fetch changed rows only; a missing row or malformed catalog never certifies a complete refresh. */
export async function refreshVersionedRows<T>(options:{previous:readonly T[];versions:Version[];key:(row:T)=>string;version:(row:T)=>number;fetchRows:(ids:string[])=>Promise<T[]>;signal?:AbortSignal}):Promise<T[]>{
 const {previous,versions,key,version,fetchRows,signal}=options;
 const check=()=>{if(signal?.aborted)throw Error('Private refresh cancelled');};
 check();
 const known=new Map(previous.map(row=>[key(row),row]));
 if(known.size!==previous.length||new Set(versions.map(row=>row.id)).size!==versions.length||versions.some(row=>!row.id||!Number.isSafeInteger(row.version)||row.version<1))throw Error('Private version catalog rejected');
 const changed=versions.filter(row=>!known.has(row.id)||version(known.get(row.id)!)<row.version).map(row=>row.id);
 for(let offset=0;offset<changed.length;offset+=50){
  const ids=changed.slice(offset,offset+50),wanted=new Set(ids),rows=await fetchRows(ids);check();
  if(rows.length!==ids.length||new Set(rows.map(key)).size!==rows.length||rows.some(row=>!wanted.has(key(row))||!Number.isSafeInteger(version(row))||version(row)<versions.find(v=>v.id===key(row))!.version))throw Error('Private row refresh incomplete');
  for(const row of rows)known.set(key(row),row);
 }
 check();return versions.map(row=>known.get(row.id)!);
}
