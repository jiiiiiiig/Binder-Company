"use client";
export type WorkspaceTab='salary'|'rates'|'labor'|'expenses'|'projects'|'insurance'|'payroll';
const groups=[
 {label:'인건비',items:[['salary','급여표'],['rates','참여율'],['labor','과제별 인건비']]},
 {label:'사업비',items:[['expenses','과제별 사업비']]},
 {label:'기본정보',items:[['projects','과제정보']]},
 {label:'HR',items:[['insurance','보험 금액·PDF'],['payroll','급여대장']],editOnly:true},
] as const;
/** Selecting a tab delegates to the existing unsaved-work guard in the workspace. */
export default function WorkspaceNav({selected,readOnly,onSelect}:{selected:string;readOnly:boolean;onSelect:(tab:WorkspaceTab)=>void}){
 const visible=groups.filter(group=>!('editOnly'in group&&group.editOnly&&readOnly));
 return <><nav className="nav-groups" aria-label="HR·과제관리 메뉴"><span className="workspace-menu-title">HR·과제관리 메뉴</span>{visible.map(group=><div key={group.label} role="group" aria-label={group.label}><span>{group.label}</span>{group.items.map(([key,label])=><button type="button" key={key} className={selected===key?'active':''} aria-current={selected===key?'page':undefined} onClick={()=>onSelect(key)}>{label}</button>)}</div>)}</nav><div className="workspace-mobile-nav"><label>업무 메뉴<select aria-label="HR·과제관리 메뉴 선택" value={selected} onChange={event=>onSelect(event.target.value as WorkspaceTab)}>{visible.map(group=><optgroup key={group.label} label={group.label}>{group.items.map(([key,label])=><option key={key} value={key}>{label}</option>)}</optgroup>)}</select></label></div></>;
}
