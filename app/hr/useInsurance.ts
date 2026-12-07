import { useEffect,useMemo,useRef,useState } from 'react';
import type { BinderAccessRole } from '../access-control';
import { startForegroundRefresh } from '../foreground-refresh';
import { environment } from '../runtime-environment';
import { useScopedState } from '../ui/useScopedState';
import { restoreDemoEvidence } from './demo-evidence';
import { canManageHr } from './evidence';
import type { InsuranceNotice } from './insurance';
import { resolveInsuranceNameLinks,type InsuranceNameLink } from './name-links';
import type { EmployeeHrProfile } from './payroll';
import { EvidenceSession,readEvidenceOriginal } from './pdf-evidence-browser';
import { loadProfiles } from './profile-store';
import { HrReadError } from './read-error';
import { loadInsurance,loadInsuranceNameLinks } from './store';
import { newestVersions } from './versions';
export function useInsurance(viewer:{userId:string;role:BinderAccessRole}|null,employees:{id:string;name:string}[]){
 const userId=viewer?.userId,role=viewer?.role,scope=`${userId}:${role}`;
 const [savedNotices,rawNotices]=useScopedState<InsuranceNotice[]>(scope,()=>[]),[error,setError]=useScopedState(scope,()=>'' ),[revision,setRevision]=useScopedState(scope,()=>1,previous=>previous+1),[nameLinks,setNameLinks]=useScopedState<InsuranceNameLink[]>(scope,()=>[]);
 const identities=useMemo(()=>resolveInsuranceNameLinks(savedNotices,employees,nameLinks),[savedNotices,employees,nameLinks]);
 const [originals]=useState(()=>new EvidenceSession());
 const [profiles,rawProfiles]=useScopedState<EmployeeHrProfile[]>(scope,()=>[]);
 const [refreshPending,setRefreshPending]=useScopedState(scope,()=>true),localWrites=useRef(0);
 const setNotices=(incoming:InsuranceNotice[])=>{localWrites.current++;rawNotices(old=>newestVersions(old,incoming,n=>`${n.month}/${n.type}`));};
 const setProfiles=(incoming:EmployeeHrProfile[])=>{localWrites.current++;rawProfiles(old=>newestVersions(old,incoming,p=>p.employeeId));};
 useEffect(()=>{
  originals.clear();localWrites.current++;
  if(!userId||!role||!canManageHr(role)||userId==='local-preview')return;
  let active=true,demoRestored=false,knownNotices:InsuranceNotice[]|undefined,knownProfiles:EmployeeHrProfile[]|undefined;
  const poll=startForegroundRefresh(async signal=>{const startedAt=localWrites.current;try{
    // Wait for every result so an early network failure cannot hide a later permission denial.
    const reads=await Promise.allSettled([loadInsurance(knownNotices,signal),loadProfiles(knownProfiles,signal),loadInsuranceNameLinks(signal)]);
    const denied=reads.find(read=>read.status==='rejected'&&read.reason instanceof HrReadError&&read.reason.accessDenied);
    if(denied?.status==='rejected')throw denied.reason;
    const failed=reads.find(read=>read.status==='rejected');if(failed?.status==='rejected')throw failed.reason;
    const [next,nextProfiles,nextNames]=reads.map(read=>read.status==='fulfilled'?read.value:undefined) as [InsuranceNotice[],EmployeeHrProfile[],InsuranceNameLink[]];
    if(!active||signal.aborted)return;
    if(startedAt!==localWrites.current){knownNotices=undefined;knownProfiles=undefined;setRefreshPending(true);void poll.refresh();return;}
    knownNotices=next;knownProfiles=nextProfiles;
    rawNotices(old=>newestVersions(old,next,n=>`${n.month}/${n.type}`));
    rawProfiles(old=>newestVersions(old,nextProfiles,p=>p.employeeId));
    setNameLinks(nextNames);setError('');setRefreshPending(false);
    if(!demoRestored){demoRestored=true;try{const restored=await restoreDemoEvidence({target:environment.target,origin:environment.origin,catalogSha256:process.env.NEXT_PUBLIC_BINDER_DEMO_DOCUMENTS_SHA256||'',originals,active:()=>active&&!signal.aborted,read:readEvidenceOriginal});if(active&&!signal.aborted&&restored)setRevision(v=>v+1);}catch{if(active&&!signal.aborted)setError('예시 PDF 원본을 연결하지 못했습니다. 직접 PDF를 선택할 수 있습니다. 저장된 보험 금액은 유지됩니다.');}}
  }catch(e){if(active){knownNotices=undefined;knownProfiles=undefined;setRefreshPending(true);
    if(e instanceof HrReadError&&e.accessDenied){originals.clear();rawNotices([]);rawProfiles([]);setNameLinks([]);setError('보험·급여자료 접근 권한을 확인하지 못했습니다. 다시 로그인해주세요.');}
    else setError('보험·급여자료 갱신이 지연됐습니다. 마지막 확인 금액을 유지하며 다시 확인합니다. 확인 전에는 증빙을 내보낼 수 없습니다.');
  }}});
  const onSaved=()=>{localWrites.current++;setRefreshPending(true);void poll.refresh();};addEventListener('binder-hr-refresh',onSaved);
  return()=>{active=false;poll.stop();removeEventListener('binder-hr-refresh',onSaved);originals.clear();};
 },[userId,role,originals,rawNotices,rawProfiles,setNameLinks,setError,setRefreshPending,setRevision]);
 const identityError=identities.issues.map(issue=>`${issue.month} ${issue.documentName}: ${issue.reason==='unlinked'?'문서 이름과 Binder 직원 연결 필요':issue.reason==='duplicate'?'같은 직원으로 연결된 보험 행 중복':'저장된 직원 연결 충돌'}`).join(' / ');
 return {notices:identities.notices,setNotices,profiles,setProfiles,nameLinks,identityIssues:identities.issues,error:error||identityError,refreshPending,originals,revision,evidenceChanged:()=>setRevision(v=>v+1),refresh:()=>dispatchEvent(new Event('binder-hr-refresh')),changed:()=>{setRevision(v=>v+1);dispatchEvent(new Event('binder-hr-refresh'));}};
}
