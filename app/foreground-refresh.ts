type Events=Pick<EventTarget,'addEventListener'|'removeEventListener'>;
/** Private data stays in tab memory. Hidden tabs make no periodic data requests. */
export function startForegroundRefresh(read:(signal:AbortSignal)=>Promise<void>,options:{intervalMs?:number;minimumGapMs?:number;timeoutMs?:number;visible?:()=>boolean;events?:Events|null}={}){
 const intervalMs=options.intervalMs??60000,gap=options.minimumGapMs??10000;
 const visible=options.visible??(()=>typeof document==='undefined'||document.visibilityState!=='hidden');
 const events=options.events===undefined?(typeof window==='undefined'?null:window):options.events;
 let stopped=false,inFlight:AbortController|null=null,queued=false,lastStarted:number|null=null;
 const tick=async(force=false)=>{
  if(stopped||!visible())return;
  if(inFlight){if(force)queued=true;return;}
  if(!force&&lastStarted!==null&&Date.now()-lastStarted<gap)return;
  const controller=new AbortController();inFlight=controller;lastStarted=Date.now();
  const timer=setTimeout(()=>controller.abort(),options.timeoutMs??15000);
  try{await read(controller.signal);}catch{/* Never emit a private response or error body. */}
  finally{clearTimeout(timer);if(inFlight===controller)inFlight=null;if(queued&&!stopped){queued=false;void tick(true);}}
 };
 const resume=()=>void tick();
 const timer=setInterval(resume,intervalMs);
 events?.addEventListener('focus',resume);events?.addEventListener('visibilitychange',resume);
 void tick();
 return {refresh:()=>tick(true),stop(){stopped=true;queued=false;clearInterval(timer);inFlight?.abort();events?.removeEventListener('focus',resume);events?.removeEventListener('visibilitychange',resume);}};
}
