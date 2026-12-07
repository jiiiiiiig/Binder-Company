"use client";
import { useEffect } from 'react';
import { supabase } from './supabase';
import { useScopedState } from './ui/useScopedState';
export function useAccessOwner(email?:string|null) {
  const [verifiedEmail,setVerifiedEmail]=useScopedState<string|null>(email,()=>null);
  useEffect(()=>{
    let active=true;
    if(email) void supabase.rpc('binder_is_access_owner').then(({data,error})=>{
      if(active&&!error&&data===true)setVerifiedEmail(email);
    },()=>{});
    return()=>{active=false;};
  },[email,setVerifiedEmail]);
  return !!email&&verifiedEmail===email;
}
