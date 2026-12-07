export const POLL_READ_TIMEOUT_MS=15000;
/** One read at a time. A still-pending SDK operation never starts a retry queue. */
export function startConnectionPoll(read:(signal:AbortSignal)=>Promise<void>,options:{intervalMs?:number;visible?:()=>boolean}={}){
 let stopped=false,inFlight:AbortController|null=null;
 const visible=options.visible??(()=>typeof document==='undefined'||document.visibilityState!=='hidden');
 const tick=async()=>{
  if(stopped||inFlight||!visible())return;
  const controller=new AbortController();inFlight=controller;
  const timeout=setTimeout(()=>controller.abort(),POLL_READ_TIMEOUT_MS);
  try{await read(controller.signal);}catch{/* Preserve the current workspace. Never log response bodies. */}
  finally{clearTimeout(timeout);if(inFlight===controller)inFlight=null;}
 };
 const interval=setInterval(()=>void tick(),options.intervalMs??10000);
 return ()=>{stopped=true;clearInterval(interval);inFlight?.abort();};
}
