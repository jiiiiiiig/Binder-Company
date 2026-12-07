"use client";
import {useState} from 'react';
import {supabase} from './supabase';
export function isDemoLoginEnvironment(){return ['demo','preview','local'].includes(process.env.NEXT_PUBLIC_BINDER_ENVIRONMENT||'');}
export default function DemoLogin(){
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 if(!isDemoLoginEnvironment())return null;
 return <form aria-label="데모 계정 로그인" onSubmit={async event=>{
  event.preventDefault();setBusy(true);setError('');
  try{const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password});if(error)throw error;setPassword('');}catch{setError('데모 계정 인증에 실패했습니다.');}finally{setBusy(false);}
 }} className="demo-login">
  <p>승인된 데모 계정으로 로그인하세요.</p>
  <label>데모 이메일<input aria-label="데모 이메일" type="email" autoComplete="username" required value={email} onChange={event=>setEmail(event.target.value)}/></label>
  <label>데모 비밀번호<input aria-label="데모 비밀번호" type="password" autoComplete="current-password" required value={password} onChange={event=>setPassword(event.target.value)}/></label>
  <button className="primary" type="submit" disabled={busy}>{busy?'인증 중…':'데모 계정으로 로그인'}</button>
  {error&&<p role="alert">{error}</p>}
 </form>;
}
