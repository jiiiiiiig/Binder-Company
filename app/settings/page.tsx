"use client";
import type { Session } from '@supabase/supabase-js';
import Link from 'next/link';
import { useEffect,useRef,useState } from 'react';
import { googleOAuthOptions,oauthHashSession } from '../auth-flow';
import DemoLogin,{ isDemoLoginEnvironment } from "../DemoLogin";
import { getFinanceAccess } from '../finance/store';
import { connectionFailure,connectionTimeoutMessage,watchInitialConnection } from '../initial-connection';
import { supabase } from '../supabase';
import BrandMark from "../ui/BrandMark";
import GlobalAccessAdmin from './GlobalAccessAdmin';
import './settings.css';

type Viewer={id:string;email:string;name:string;local:boolean};
export default function SettingsPage(){
 const demoAuth=isDemoLoginEnvironment();
 const [viewer,setViewer]=useState<Viewer|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(''),[email,setEmail]=useState('');
 const [connectionRetryRequired,setConnectionRetryRequired]=useState(false);
 const identity=useRef<string|null>(null),generation=useRef(0);
 useEffect(()=>{const lifetime=generation;
  let live=true,unsubscribe:(()=>void)|undefined;
  const connection=watchInitialConnection(stage=>{
   if(!live)return;live=false;generation.current++;
   setViewer(null);setConnectionRetryRequired(true);setError(connectionTimeoutMessage(stage));setReady(true);
  });
  // Local previews never query or save either production membership table.
  const load=async(session:Session|null)=>{
   const request=++generation.current;if(!live)return;
   if(identity.current!==(session?.user.id??null))setViewer(null);
   identity.current=session?.user.id??null;setEmail(session?.user.email||'');
   if(!session){setViewer(null);setConnectionRetryRequired(false);setReady(true);return;}
   try{
    connection.stage('permission');const role=await getFinanceAccess(connection.signal);
    if(!live||request!==generation.current||identity.current!==session.user.id)return;
    if(role!=='owner'){setViewer(null);setConnectionRetryRequired(false);setError('전체 설정은 BINDER 관리자만 접근할 수 있습니다.');setReady(true);return;}
    setViewer({id:session.user.id,email:session.user.email||'',name:session.user.user_metadata?.full_name||session.user.user_metadata?.name||session.user.email||'관리자',local:false});setError('');setConnectionRetryRequired(false);setReady(true);
   }catch(cause){if(live&&request===generation.current){if(['42501','28000','401','PGRST301'].includes(String((cause as {code?:string})?.code)))setViewer(null);const failure=connectionFailure('permission',cause);setError(failure.message);setConnectionRetryRequired(failure.retryConnection);setReady(true);}}
  };
  const init=async()=>{
   try{
    const params=new URLSearchParams(location.hash.replace(/^#/,'')),callbackError=params.get('error_description')||params.get('error'),tokens=oauthHashSession(location.hash);
    if(location.hash)history.replaceState(null,'',location.pathname+location.search);
    if(callbackError)throw new Error('Google 로그인을 완료하지 못했습니다.');
    const result=tokens?await supabase.auth.setSession(tokens):await supabase.auth.getSession();if(!live||!connection.isCurrent())return;if(result.error)throw result.error;
    await load(result.data.session);if(!live)return;
    connection.complete();
    const {data}=supabase.auth.onAuthStateChange((_event,session)=>setTimeout(()=>{if(live)void load(session);},0));unsubscribe=()=>data.subscription.unsubscribe();
   }catch(cause){if(live){const failure=connectionFailure('session',cause);setError(failure.message);setConnectionRetryRequired(failure.retryConnection);setReady(true);}}finally{connection.complete();}
  };
  void init();return()=>{live=false;connection.cancel();lifetime.current++;unsubscribe?.();};
 },[]);
 const signIn=async()=>{
  setError('');if(email){generation.current++;identity.current=null;await supabase.auth.signOut({scope:'local'});setViewer(null);setEmail('');}
  try{sessionStorage.setItem('binder:return-module','settings');}catch{/* Optional navigation preference, never authorization. */}
  const {error}=await supabase.auth.signInWithOAuth({provider:'google',options:googleOAuthOptions(location.origin)});if(error)setError(`로그인 시작 실패: ${error.message}`);
 };
 if(viewer)return <GlobalAccessAdmin key={viewer.id} email={viewer.email} name={viewer.name} local={viewer.local} onAccessDenied={()=>{generation.current++;setViewer(null);setError('관리자 연결을 다시 확인해야 합니다. 다시 로그인해주세요.');}} onSignOut={async()=>{generation.current++;identity.current=null;await supabase.auth.signOut({scope:'local'});setViewer(null);setEmail('');setError('');}}/>;
 return <main className="auth-page"><section className="auth-card"><div className="brand-lockup auth-brand"><BrandMark className="brand-symbol"/><h1 className="brand-title"><span>전체 설정</span><strong>BINDER <em>바인더</em></strong></h1></div><p>{connectionRetryRequired?'연결을 완료하지 못했습니다.':ready?(demoAuth?'데모 계정으로 로그인하세요.':'관리자 Google 계정으로 로그인하세요.'):'관리자 연결을 확인하고 있습니다.'}</p>{email&&<p>{email}</p>}{error&&<div className="auth-error" role="alert">{error}</div>}{connectionRetryRequired?<button className="google-login" type="button" onClick={()=>location.reload()}>연결 다시 확인</button>:<>{ready&&!demoAuth&&<button className="google-login" type="button" onClick={()=>void signIn()}><b>G</b>{email?'다른 Google 계정 선택':'Google 계정 선택하여 로그인'}</button>}{ready&&<DemoLogin/>}</>}<Link className="settings-auth-back" href="/" prefetch={false}>HR·과제관리로 이동</Link></section></main>;
}
