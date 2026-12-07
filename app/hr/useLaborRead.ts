import {useEffect,useState} from 'react';
import {supabase} from '../supabase';
import type {LaborMonthResult} from './labor-engine';
import {startForegroundRefresh} from '../foreground-refresh';
type Outcome=Pick<LaborMonthResult,'amount'|'executableAmount'|'payrollAmount'|'forecast'|'issues'|'kind'|'rate'>;
type Outcomes=Record<string,Record<string,Record<string,Outcome>>>;
export function useLaborRead(enabled:boolean,updatedAt:string|null){
 const [state,setState]=useState<{updatedAt:string|null;values:Outcomes}>({updatedAt:null,values:{}});
 useEffect(()=>{setState({updatedAt:null,values:{}});if(!enabled||!updatedAt)return;let active=true;
  const poll=startForegroundRefresh(async signal=>{try{const {data,error}=await supabase.rpc('binder_hr_labor_amounts',{p_expected_updated_at:updatedAt}).abortSignal(signal);if(active&&!signal.aborted)setState({updatedAt,values:error?{}:data||{}});}catch{if(active&&!signal.aborted)setState({updatedAt,values:{}})}});
  return()=>{active=false;poll.stop()};
 },[enabled,updatedAt]);
 return state.updatedAt===updatedAt?state.values:{};
}
