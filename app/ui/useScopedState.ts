"use client";
import { useCallback,useState,type Dispatch,type SetStateAction } from 'react';

/** Reset a draft when its owning props change, before rendering the new scope.
 * Initializers/resetters must be pure. Async cancellation still belongs to the
 * owning effect; the setter intentionally retains React's normal stable identity.
 */
export function useScopedState<T>(scope:unknown,initialize:()=>T,reset:(previous:T)=>T=initialize):[T,Dispatch<SetStateAction<T>>]{
 const [cell,setCell]=useState(()=>({scope,value:initialize()}));
 let value=cell.value;
 if(!Object.is(cell.scope,scope)){
  value=reset(cell.value);
  setCell({scope,value});
 }
 const setValue=useCallback<Dispatch<SetStateAction<T>>>(action=>{
  setCell(previous=>({...previous,value:typeof action==='function'?(action as (value:T)=>T)(previous.value):action}));
 },[]);
 return [value,setValue];
}
