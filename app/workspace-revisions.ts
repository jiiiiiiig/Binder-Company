import {categoriesFor,type FundingStandard} from "./expense-model.ts";
import type {SavedPageChange} from "./workspace-restore.ts";
import type {YouthSlot} from "./hr/youth-obligation.ts";

type Scalar = string | number | boolean | null;
type Unit = "원" | "%";
type Group = "expense-line" | "expense-budget" | "labor-budget" | "labor-person" | "labor-settings" | "project-info";
type Target = {group:Group;itemId:string};
export type RevisionScope = {projectId:string;area:"expense"|"labor";title:string;target?:Target;field?:string;month?:string};
export type RevisionChange = {
  field:string; label:string; before:Scalar; after:Scalar; unit?:Unit; month?:string;
};
export type ItemRevision = Target & {projectId:string;label:string;changes:RevisionChange[]};
export type RevisionSave = {
  id:string; updatedAt:string; actorName?:string; actorEmail?:string; revisions?:ItemRevision[];
  pageChanges?:SavedPageChange[]; restoredFrom?:string;
  category?:string;target?:string;title?:string;detail?:string;details?:string[];
};

type ExpenseLine = {id:string;title:string;phaseId?:string;category:string;cash:number;inkind:number;carryoverCash?:number;executed:boolean;evidence:boolean;memo:string};
type Phase = {id?:string;label:string;cashBudget:number;inkindBudget:number;laborCashBudget?:number;laborInkindBudget?:number;laborCarryoverCashBudget?:number;laborChecks:Record<string,{cash:boolean;inkind:boolean}>};
type Allocation = {employeeId:string;kind:string;phaseKinds?:Record<string,string>;monthKinds?:Record<string,string>;rates:Record<string,number>;excluded?:Record<string,boolean>;youthNew?:boolean;prohibited?:boolean};
type Workspace = {
  employees:{id:string;name:string}[];
  projects:{id:string;lines:ExpenseLine[];phases:Phase[];allocations:Allocation[];fundingStandard?:FundingStandard;laborMethod?:string;youthSlots?:YouthSlot[]}[];
};

const keyUnion=(a:object={},b:object={})=>new Set([...Object.keys(a),...Object.keys(b)]);
const unionById=<T,>(a:T[],b:T[],id:(item:T)=>string)=>{
  const left=new Map(a.map(item=>[id(item),item])),right=new Map(b.map(item=>[id(item),item]));
  return Array.from(new Set([...left.keys(),...right.keys()]),key=>({id:key,left:left.get(key),right:right.get(key)}));
};
const phaseId=(projectId:string,phase:Phase,index:number)=>phase.id||`${projectId}-phase-${index+1}`;
export const revisionTargetKey=({group,itemId}:Target)=>JSON.stringify([group,itemId]);
const revisionArea=(group:Group)=>group==="expense-line"||group==="expense-budget"?"expense":"labor";
export const matchesRevisionScope=(item:ItemRevision,scope:RevisionScope)=>
  item.group!=="project-info"&&item.projectId===scope.projectId&&revisionArea(item.group)===scope.area&&(!scope.target||revisionTargetKey(item)===revisionTargetKey(scope.target));

// Record only fields shown in the expense and labor workspace. Never copy whole rows,
// employee profiles, documents or the rest of the workspace into revision history.
export function collectWorkspaceRevisions(before:Workspace,after:Workspace):ItemRevision[] {
  const revisions:ItemRevision[]=[];
  const employees=new Map([...before.employees,...after.employees].map(employee=>[employee.id,employee.name]));
  for(const {id:projectId,left:old,right:next} of unionById(before.projects,after.projects,p=>p.id)){
    if(!old&&!next)continue;
    const addItem=(group:Group,itemId:string,label:string)=>{
      const changes:RevisionChange[]=[];
      return (field:string,fieldLabel:string,before:Scalar|undefined,after:Scalar|undefined,unit?:Unit,month?:string)=>{
        if((before??null)===(after??null))return;
        if(!changes.length)revisions.push({projectId,group,itemId,label,changes});
        changes.push({field,label:fieldLabel,before:before??null,after:after??null,unit,month});
      };
    };
    const oldPhases=(old?.phases??[]).map((p,i)=>({...p,id:phaseId(projectId,p,i)}));
    const newPhases=(next?.phases??[]).map((p,i)=>({...p,id:phaseId(projectId,p,i)}));
    const phaseName=(phases:Phase[],id?:string)=>phases.find(p=>p.id===id)?.label??null;
    const categoryName=(line:ExpenseLine|undefined,standard?:FundingStandard)=>line?(categoriesFor(standard)?.find(category=>category.key===line.category)?.name||line.category):null;
    for(const {id,left:a,right:b} of unionById(old?.lines??[],next?.lines??[],line=>line.id)){
      const label=b?.title||a?.title||"이름 없는 내역";
      const record=addItem("expense-line",id,label);
      if(!a||!b)record("status","내역 상태",a?"등록됨":"미등록",b?"등록됨":"삭제됨");
      record("title","집행 내역",a?.title,b?.title);
      if(a?.category!==b?.category||old?.fundingStandard!==next?.fundingStandard)record("category","비목",categoryName(a,old?.fundingStandard),categoryName(b,next?.fundingStandard));
      if(a?.phaseId!==b?.phaseId)record("phaseId","연차",phaseName(oldPhases,a?.phaseId),phaseName(newPhases,b?.phaseId));
      record("cash","현금",a?.cash,b?.cash,"원");
      record("inkind","현물",a?.inkind,b?.inkind,"원");
      record("carryoverCash","계속비(현금)",a?a.carryoverCash??0:null,b?b.carryoverCash??0:null,"원");
      record("executed","집행 완료",a?.executed,b?.executed);
      record("evidence","증빙 확인",a?.evidence,b?.evidence);
      record("memo","메모",a?.memo||null,b?.memo||null);
    }
    for(const {id,left:a,right:b} of unionById(oldPhases,newPhases,p=>p.id)){
      const label=b?.label||a?.label||"연차";
      const expense=addItem("expense-budget",id,`${label} · 사업비 예산`);
      expense("cashBudget","연차 현금 총액",a?.cashBudget,b?.cashBudget,"원");
      expense("inkindBudget","연차 현물 총액",a?.inkindBudget,b?.inkindBudget,"원");
      const labor=addItem("labor-budget",id,`${label} · 인건비 예산·집행`);
      labor("laborCashBudget","인건비 현금 예산",a?.laborCashBudget??a?.cashBudget,b?.laborCashBudget??b?.cashBudget,"원");
      labor("laborInkindBudget","인건비 현물 예산",a?.laborInkindBudget??a?.inkindBudget,b?.laborInkindBudget??b?.inkindBudget,"원");
      labor("laborCarryoverCashBudget","인건비 계속비(현금)",a?a.laborCarryoverCashBudget??0:null,b?b.laborCarryoverCashBudget??0:null,"원");
      for(const month of keyUnion(a?.laborChecks,b?.laborChecks)){
        labor("cash","현금 집행 완료",a?!!a.laborChecks[month]?.cash:null,b?!!b.laborChecks[month]?.cash:null,undefined,month);
        labor("inkind","현물 집행 완료",a?!!a.laborChecks[month]?.inkind:null,b?!!b.laborChecks[month]?.inkind:null,undefined,month);
      }
    }
    for(const {id,left:a,right:b} of unionById(old?.allocations??[],next?.allocations??[],allocation=>allocation.employeeId)){
      const labor=addItem("labor-person",id,employees.get(id)||"이름을 확인할 수 없는 직원");
      labor("kind","기본 인건비 구분",a?.kind,b?.kind);
      labor("youthNew","청년 신규",a?!!a.youthNew:null,b?!!b.youthNew:null);
      labor("prohibited","참여 제한",a?!!a.prohibited:null,b?!!b.prohibited:null);
      for(const phase of keyUnion(a?.phaseKinds,b?.phaseKinds)){
        const label=phaseName(newPhases,phase)||phaseName(oldPhases,phase)||"연차";
        labor(`phaseKind:${phase}`,`${label} · 인건비 구분`,a?.phaseKinds?.[phase]??a?.kind,b?.phaseKinds?.[phase]??b?.kind);
      }
      for(const month of keyUnion(a?.rates,b?.rates))labor("rate","참여율",a?a.rates[month]??0:null,b?b.rates[month]??0:null,"%",month);
      for(const month of keyUnion(a?.excluded,b?.excluded))labor("excluded","미참여",a?!!a.excluded?.[month]:null,b?!!b.excluded?.[month]:null,undefined,month);
      for(const month of keyUnion(a?.monthKinds,b?.monthKinds))labor("monthKind","월 현금·현물 구분",a?.monthKinds?.[month],b?.monthKinds?.[month],undefined,month);
    }
    const methodLabel=(project:typeof old)=>project?(project.laborMethod==="actual-insurance"?"4대보험 실비":"급여 기준"):null;
    const settings=addItem("labor-settings",projectId,"인건비 설정");
    settings("method","인건비 산정 방식",methodLabel(old),methodLabel(next));
    const youthSummary=(slots:YouthSlot[]|undefined)=>slots?.map((slot,index)=>{
      const assignments=slot.assignments.map(({employeeId,start,end})=>`${employees.get(employeeId)||"미배정"} (${start} ~ ${end})`);
      return `${index+1}번 자리: ${assignments.join(", ")||"미배정"}`;
    }).join("\n")||null;
    if(JSON.stringify(old?.youthSlots??[])!==JSON.stringify(next?.youthSlots??[])){
      settings("youthSlots","청년의무 배정",youthSummary(old?.youthSlots),youthSummary(next?.youthSlots));
    }
  }
  return revisions;
}

export function scopedWorkspaceRevisions(history:RevisionSave[],scope:RevisionScope) {
  return history.flatMap(save=>{
    const items=(save.revisions??[]).filter(item=>matchesRevisionScope(item,scope)).flatMap(item=>{
      const changes=item.changes.filter(change=>(!scope.field||change.field===scope.field)&&(!scope.month||change.month===scope.month));
      return changes.length?[{...item,changes}]:[];
    });
    return items.length?[{id:save.id,updatedAt:save.updatedAt,actor:save.actorName||save.actorEmail||"기록자 정보 없음",items}]:[];
  });
}

export function formatRevisionValue(value:Scalar,unit?:Unit){
  if(value===null||value==="")return "비어 있음";
  if(typeof value==="boolean")return value?"예":"아니요";
  if(typeof value==="number")return value.toLocaleString("ko-KR",{maximumFractionDigits:10})+(unit??"");
  return value;
}
