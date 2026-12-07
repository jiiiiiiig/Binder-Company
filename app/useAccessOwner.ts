"use client";
import {useEffect,useState} from 'react';
import {supabase} from './supabase';
export function useAccessOwner(email?:string|null) {
  const [verifiedEmail,setVerifiedEmail]=useState<string|null>(null);
  useEffect(()=>{
    let active=true;
    setVerifiedEmail(null);
    if(email) void supabase.rpc('binder_is_access_owner').then(({data,error})=>{
      if(active&&!error&&data===true)setVerifiedEmail(email);
    },()=>{});
    return()=>{active=false;};
  },[email]);
  return !!email&&verifiedEmail===email;
}
