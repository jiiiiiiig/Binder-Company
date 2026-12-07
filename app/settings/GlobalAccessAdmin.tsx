"use client";
import { useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState } from 'react';
import { getFinanceAccess,loadMembers,upsertMember } from '../finance/store';
import ModuleNav from '../ModuleNav';
import { supabase } from '../supabase';
import { useScopedState } from "../ui/useScopedState";
import WorkspaceHeading from "../ui/WorkspaceHeading";
import { accessEmail,accessMap,combineAccessRows,hrCasIdentity,isSettingsOwner,planAccessRow,sameHrBase,SETTINGS_OWNER,type AccessChoice,type FinanceAccessRow,type GlobalAccessRow,type HrAccessRow,type HrChoice } from './access-state';

type Props={email:string;name:string;local:boolean;onSignOut:()=>Promise<void>;onAccessDenied:()=>void};
const causeText=(cause:unknown)=>cause instanceof Error?cause.message:'요청 결과를 확인하지 못했습니다.';
const denied=(cause:unknown)=>['42501','28000','401','PGRST301'].includes(String((cause as {code?:string})?.code));
async function readHr():Promise<HrAccessRow[]>{
 const {data,error}=await supabase.from('authorized_users').select('email,display_name,role,active,created_at').order('email');
 if(error)throw Object.assign(new Error(error.message),{code:error.code});return (data||[]) as HrAccessRow[];
}
export default function GlobalAccessAdmin({email,name,local,onSignOut,onAccessDenied}:Props){
 const [rows,setRows]=useState<GlobalAccessRow[]>([]),[baseHr,setBaseHr]=useState<HrAccessRow[]>([]),[baseFinance,setBaseFinance]=useState<FinanceAccessRow[]>([]),[loading,setLoading]=useScopedState(`${local}:${email}`,()=>true),[busy,setBusy]=useState(false),[message,setMessage]=useScopedState(`${local}:${email}`,()=>'' ),[failures,setFailures]=useScopedState<string[]>(`${local}:${email}`,()=>[]),[newEmail,setNewEmail]=useState(''),[newName,setNewName]=useState(''),[attention,setAttention]=useState(0);
 const mounted=useRef(true),operation=useRef(0),dirtyRef=useRef(false),busyRef=useRef(false),deniedRef=useRef(onAccessDenied);useLayoutEffect(()=>{deniedRef.current=onAccessDenied;},[onAccessDenied]);
 const hrMap=useMemo(()=>accessMap(baseHr),[baseHr]),financeMap=useMemo(()=>accessMap(baseFinance),[baseFinance]);
 const plans=useMemo(()=>rows.map(row=>({row,plan:planAccessRow(row,hrMap.get(row.email),financeMap.get(row.email),email)})),[rows,hrMap,financeMap,email]);
 const changed=plans.filter(item=>item.plan.hr||item.plan.finance),hasAddDraft=!!(newEmail.trim()||newName.trim()),dirty=changed.length>0||hasAddDraft;useLayoutEffect(()=>{dirtyRef.current=dirty;busyRef.current=busy;},[dirty,busy]);
 const load=useCallback(()=>{
  if(dirtyRef.current||busyRef.current)return;
  const request=++operation.current;
  const read=async()=>{
   const hr=local?[{email,display_name:'관리자',role:'admin' as const,active:true}]:await readHr();
   const finance=local?[]:await loadMembers();
   return {hr,finance};
  };
  return read().then(({hr,finance})=>{
   if(!mounted.current||request!==operation.current)return;
   const combined=combineAccessRows(hr,finance,email);setBaseHr(hr);setBaseFinance(finance);setRows(combined);
  }).catch((cause:unknown)=>{if(mounted.current&&request===operation.current){setMessage(causeText(cause));if(denied(cause))deniedRef.current();}})
   .finally(()=>{if(mounted.current&&request===operation.current)setLoading(false);});
 },[local,email,setLoading,setMessage]);
 useEffect(()=>{const lifetime=operation;mounted.current=true;void load();return()=>{mounted.current=false;lifetime.current++;}},[load]);
 useEffect(()=>{const before=(event:BeforeUnloadEvent)=>{if(dirtyRef.current||busyRef.current){event.preventDefault();event.returnValue='';}};addEventListener('beforeunload',before);return()=>removeEventListener('beforeunload',before);},[]);
 const navigate=(href:string)=>{if(dirty||busy){setMessage('현재 설정의 변경사항을 먼저 저장하거나 취소하세요.');setAttention(n=>n+1);return;}location.assign(href);};
 const patch=(target:string,change:Partial<GlobalAccessRow>)=>{if(busy||loading||isSettingsOwner(target,email))return;setRows(current=>current.map(row=>row.email===target?{...row,...change}:row));};
 const add=()=>{
  const target=accessEmail(newEmail);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)||target.length>254){setMessage('이메일 주소를 정확히 입력해주세요.');return;}
  if(rows.some(row=>row.email===target)){setMessage('이미 명단에 있습니다. 해당 행에서 권한을 변경하세요.');return;}
  setRows(current=>[...current,{email:target,name:newName.trim(),hr:'none',finance:'none'}]);setNewEmail('');setNewName('');setMessage('명단에 추가했습니다. 업무 권한을 선택한 뒤 위에서 저장하세요.');
 };
 const discard=()=>{if(busy)return;if(!dirty||confirm('저장하지 않은 권한 변경을 모두 취소할까요?')){setRows(combineAccessRows(baseHr,baseFinance,email));setNewEmail('');setNewName('');setMessage('저장하지 않은 변경을 취소했습니다.');setFailures([]);}};
 const save=async()=>{
  if(!dirty||loading||busyRef.current)return;
  if(hasAddDraft){setMessage('새 사용자 입력을 명단에 추가하거나 비운 뒤 저장해주세요.');return;}
  busyRef.current=true;setBusy(true);setMessage('');setFailures([]);operation.current++;
  const nextHr=accessMap(baseHr),nextFinance=accessMap(baseFinance),issues:string[]=[];let hrSaved=0,financeSaved=0;
  try{
   if(!local&&await getFinanceAccess()!=='owner'){deniedRef.current();return;}
   // The preflight is explanatory only. Existing HR rows also require exact
   // old-field UPDATE filters atomically; new rows INSERT without overwriting.
   const currentHr=local?accessMap(baseHr):accessMap(await readHr());
   for(const {row,plan} of changed){
    if(!mounted.current)return;
    if(plan.hr){
     if(!sameHrBase(hrMap.get(row.email),currentHr.get(row.email)))issues.push(`${row.email} · HR·과제관리: 다른 창에서 변경되어 저장하지 않았습니다. 초안을 유지합니다.`);
     else try{
      let saved:HrAccessRow;
      if(local)saved={...plan.hr,created_at:hrMap.get(row.email)?.created_at};
      else{
       const original=hrMap.get(row.email);
       if(original){
        const expected=hrCasIdentity(original);
        let query=supabase.from('authorized_users').update({...plan.hr,email:expected.email}).eq('email',expected.email).eq('role',expected.role).eq('active',expected.active);
        query=expected.displayName===null?query.is('display_name',null):query.eq('display_name',expected.displayName);
        const {data,error}=await query.select('email,display_name,role,active,created_at').maybeSingle();
        if(error)throw Object.assign(new Error(error.message),{code:error.code});
        if(!data)throw Object.assign(new Error('다른 창에서 HR 권한이 먼저 변경되었습니다. 최신 명단을 확인해주세요.'),{code:'40001'});
        saved=data as HrAccessRow;
       }else{
        const {data,error}=await supabase.from('authorized_users').insert(plan.hr).select('email,display_name,role,active,created_at').single();
        if(error){if(error.code==='23505')throw Object.assign(new Error('다른 창에서 이 이메일을 먼저 등록했습니다. 최신 명단을 확인해주세요.'),{code:'40001'});throw Object.assign(new Error(error.message),{code:error.code});}
        if(!data)throw new Error('저장 결과를 확인하지 못했습니다.');saved=data as HrAccessRow;
       }
      }
      nextHr.set(row.email,saved);hrSaved++;
     }catch(cause){issues.push(`${row.email} · HR·과제관리: ${causeText(cause)} 적용 여부를 확인해주세요. 초안을 유지합니다.`);if(denied(cause)){deniedRef.current();return;}}
    }
    if(plan.finance)try{
     if(!local)await upsertMember(plan.finance,plan.finance.version);
     nextFinance.set(row.email,{...plan.finance,version:plan.finance.version+1,updatedAt:nextFinance.get(row.email)?.updatedAt||''});financeSaved++;
    }catch(cause){issues.push(`${row.email} · 매출·매입관리: ${causeText(cause)} 초안을 유지합니다.`);if(denied(cause)){deniedRef.current();return;}}
   }
  }catch(cause){issues.push(`일괄 저장을 완료하지 못했습니다: ${causeText(cause)} 저장되지 않은 초안은 유지됩니다.`);if(denied(cause))deniedRef.current();}
  finally{
   if(mounted.current){setBaseHr([...nextHr.values()]);setBaseFinance([...nextFinance.values()]);setFailures(issues);setMessage(`${local?'로컬 점검만 반영 · ':''}HR·과제관리 ${hrSaved}건, 매출·매입관리 ${financeSaved}건 저장 확인${issues.length?` · 확인 필요 ${issues.length}건. 성공한 부분만 반영하고 나머지 초안을 유지했습니다.`:'.'}`);setBusy(false);busyRef.current=false;}
  }
 };
 return <main className="settings-root binder-workspace"><header className="topbar"><WorkspaceHeading area="업무 공간" title="전체 설정"/><div className="settings-identity"><span>{name} · {email}</span><button className="ghost" disabled={busy} onClick={()=>{if(dirty){setMessage('변경사항을 먼저 저장하거나 취소하세요.');setAttention(n=>n+1);}else void onSignOut();}}>로그아웃</button></div></header><ModuleNav active="settings" email={local?SETTINGS_OWNER:email} hrAllowed financeAllowed onNavigate={navigate}/>
 <section className="settings-access"><div className="section-head"><div><h2>사용자 권한</h2><p>각 업무의 접근 권한을 별도로 설정합니다. 변경한 항목만 저장합니다.</p></div></div>
 <div className={`settings-save-bar ${dirty?'has-changes':''} ${attention?`save-nudge-${attention%2}`:''}`}><div><strong>{loading?'허용 명단을 불러오는 중…':hasAddDraft?'새 사용자를 명단에 추가해주세요.':dirty?`저장하지 않은 사용자 ${changed.length}명`:'최신 저장값과 동일합니다.'}</strong>{local&&<small>로컬 미리보기 · 운영 권한은 변경하지 않습니다.</small>}</div><div className="settings-actions"><button className="ghost" disabled={loading||busy||dirty} onClick={()=>{setLoading(true);setMessage('');setFailures([]);void load();}}>새로고침</button><button className="ghost" disabled={loading||busy||!dirty} onClick={discard}>수정 취소</button><button className="primary save-target" disabled={loading||busy||!dirty} onClick={()=>void save()}>{busy?'저장 중…':'변경사항 저장'}</button></div></div>
 <form className="settings-add" onSubmit={event=>{event.preventDefault();add();}}><label>이름<input value={newName} disabled={busy||loading} onChange={event=>setNewName(event.target.value)}/></label><label>이메일<input type="email" required value={newEmail} disabled={busy||loading} onChange={event=>setNewEmail(event.target.value)} placeholder="fixture-user-004@example.invalid"/></label><button className="ghost" disabled={busy||loading}>명단에 추가</button></form>
 {message&&<p className="settings-message" role="status">{message}</p>}{failures.length>0&&<ul className="settings-failures" role="alert">{failures.map((failure,index)=><li key={index}>{failure}</li>)}</ul>}
 <div className="settings-table-wrap"><table className="settings-table"><thead><tr><th>이름</th><th>이메일</th><th>HR·과제관리</th><th>매출·매입관리</th><th>관리</th></tr></thead><tbody>{loading?<tr><td colSpan={5}>불러오는 중입니다.</td></tr>:rows.map(row=>{const owner=isSettingsOwner(row.email,email),newRow=!hrMap.has(row.email)&&!financeMap.has(row.email);return <tr key={row.email}><td><input aria-label={`${row.email} 이름`} value={row.name} disabled={owner||busy} onChange={event=>patch(row.email,{name:event.target.value})}/></td><td>{row.email}{owner&&<small>관리자 본인 · 고정</small>}</td><td>{owner?<span className="settings-owner">관리자</span>:<select aria-label={`${row.email} HR·과제관리 권한`} value={row.hr} disabled={busy} onChange={event=>patch(row.email,{hr:event.target.value as HrChoice})}><option value="none">권한 없음</option><option value="viewer">조회 전용</option><option value="editor">수정 가능</option>{row.hr==='admin'&&<option value="admin" disabled>기존 관리자 · 유지</option>}</select>}</td><td>{owner?<span className="settings-owner">관리자</span>:<select aria-label={`${row.email} 매출·매입관리 권한`} value={row.finance} disabled={busy} onChange={event=>patch(row.email,{finance:event.target.value as AccessChoice})}><option value="none">권한 없음</option><option value="viewer">조회 전용</option><option value="editor">수정 가능</option></select>}</td><td>{!owner&&newRow?<button className="ghost" disabled={busy} onClick={()=>setRows(current=>current.filter(item=>item.email!==row.email))}>추가 취소</button>:<span>—</span>}</td></tr>;})}</tbody></table></div><p className="settings-help">권한 없음으로 저장하면 해당 업무 접근만 중지합니다. 계정과 기존 업무 자료는 삭제하지 않습니다.</p></section></main>;
}
