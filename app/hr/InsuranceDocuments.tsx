"use client";
import {useState} from 'react';
import {sortProjects} from '../project-order';
import EvidencePanel from './EvidencePanel';
import type {LaborProject,LaborEmployee} from './labor-engine';
import type {BinderAccessRole} from '../access-control';
import type {EvidenceSession} from './pdf-evidence-browser';
import type {InsuranceNameLink} from './name-links';
export default function InsuranceDocuments({role,projects,employees,originals,nameLinks,revision,onChanged}:{role:BinderAccessRole;projects:(LaborProject&{alias:string})[];employees:(LaborEmployee&{name:string})[];originals:EvidenceSession;nameLinks:InsuranceNameLink[];revision:number;onChanged:()=>void}){
 const [id,setId]=useState('');const options=sortProjects(projects.filter(p=>p.status==='참여중'||p.status==='수행완료')),project=options.find(p=>p.id===id);
 const months:string[]=[];
 if(project)for(const phase of project.phases){let month=phase.start;while(/^\d{4}-(0[1-9]|1[0-2])$/.test(month)&&month<=phase.end&&months.length<1200){months.push(month);const year=Number(month.slice(0,4)),number=Number(month.slice(5));month=number===12?`${year+1}-01`:`${year}-${String(number+1).padStart(2,'0')}`;}}
 return <section className="hr-panel" aria-label="보험 증빙 PDF"><header className="hr-toolbar"><div><h2>보험 증빙 · PDF 마스킹</h2><p>PDF를 올린 뒤 제출할 과제를 골라 내려받으세요.</p></div></header><EvidencePanel role={role} project={project} employees={employees} months={months} originals={originals} nameLinks={nameLinks} sourceRevision={revision} onOriginalsChanged={onChanged} projectControl={disabled=><label>제출할 과제<select aria-label="PDF 마스킹 과제" value={project?.id||''} disabled={disabled||!options.length} onChange={e=>setId(e.target.value)}><option value="">제출할 과제를 선택하세요</option>{options.map(p=><option key={p.id} value={p.id}>{p.alias}</option>)}</select></label>}/>{!options.length&&<p className="hr-bulk-guide">참여중 또는 수행완료 과제를 등록하면 과제별 참여인력에 맞춰 내려받을 수 있습니다.</p>}</section>;
}
