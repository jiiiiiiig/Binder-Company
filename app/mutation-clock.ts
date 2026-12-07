/** Per-workspace invalidation counter. It carries no application data.
 * The current port is retained for save/poll guards; React observes every write
 * through subscribe/getSnapshot, including restores and conflict resolution.
 */
export function createMutationClock(){
 let value=0;
 const listeners=new Set<()=>void>();
 const write=(next:number)=>{if(Object.is(value,next))return;value=next;for(const listener of listeners)listener();};
 return {
  get current(){return value;},
  set current(next:number){write(next);},
  increment:()=>write(value+1),
  getSnapshot:()=>value,
  subscribe:(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};},
 };
}
