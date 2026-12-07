import { useEffect } from 'react';
import { startForegroundRefresh } from '../foreground-refresh';
import { supabase } from '../supabase';
import { useScopedState } from '../ui/useScopedState';
import type { LaborMonthResult } from './labor-engine';
type Outcome=Pick<LaborMonthResult,'amount'|'executableAmount'|'payrollAmount'|'forecast'|'issues'|'kind'|'rate'>;
type Outcomes=Record<string,Record<string,Record<string,Outcome>>>;
export function useLaborRead(enabled:boolean,updatedAt:string|null){
 const [state,setState]=useScopedState<{updatedAt:string|null;values:Outcomes}>(`${enabled}:${updatedAt}`,()=>({updatedAt:null,values:{}}));
 useEffect(()=>{if(!enabled||!updatedAt)return;let active=true;
  const poll=startForegroundRefresh(async signal=>{try{const {data,error}=await supabase.rpc('binder_hr_labor_amounts',{p_expected_updated_at:updatedAt}).abortSignal(signal);if(active&&!signal.aborted)setState({updatedAt,values:error?{}:data||{}});}catch{if(active&&!signal.aborted)setState({updatedAt,values:{}})}});
  return()=>{active=false;poll.stop()};
 },[enabled,updatedAt,setState]);
 return state.updatedAt===updatedAt?state.values:{};
}
