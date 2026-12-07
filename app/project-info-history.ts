import {fundingStandardLabels,type FundingStandard} from "./expense-model.ts";
import type {ItemRevision,RevisionChange,RevisionSave} from "./workspace-revisions.ts";
import type {PageVersion} from './workspace-restore.ts';

export const projectInfoFields = {
  status:"상태",alias:"별명",managementNo:"과제관리번호",role:"참여형태",threeFive:"3책5공",
  lead:"주관 연구책임자",ourLead:"연구책임자",name:"과제명",number:"과제번호",program:"사업명",
  ministry:"소관부처",agency:"전문기관",agencyMemo:"전문기관 연락처·메모",submission:"접수처",payment:"집행처",
  accounting:"회계법인",accountingMemo:"회계법인 연락처·메모",start:"시작월",end:"종료월",
  governmentTotal:"총정부지원금",ourGovernment:"우리정부지원금",participants:"참여기관",sales:"매출액",employment:"고용",
  youthRequired:"청년의무 필요 인원",
} as const;

type Field=keyof typeof projectInfoFields;
type BasicProject = Partial<Record<Field,RevisionChange["before"]>> & {
  id:string;laborMethod?:string;multiplier?:boolean;fundingStandard?:FundingStandard;
  phases:{label:string;stage?:string;start:string;end:string}[];
};
const labor=(p:BasicProject)=>p.laborMethod==="actual-insurance"?"실제 4대보험":p.multiplier?"1.1배":"1배";
const periods=(p:BasicProject)=>p.phases.map(phase=>
  [phase.stage,phase.label,`${phase.start} ~ ${phase.end}`].filter(Boolean).join(" · ")).join("\n");

export function collectProjectInfoRevisions(previous:BasicProject[],saved:BasicProject[]):ItemRevision[]{
  const before=new Map(previous.map(p=>[p.id,p])),after=new Map(saved.map(p=>[p.id,p]));
  return Array.from(new Set([...before.keys(),...after.keys()])).flatMap(projectId=>{
    const old=before.get(projectId),next=after.get(projectId);
    const label=String(next?.alias||old?.alias||next?.name||old?.name||"과제");
    const changes:RevisionChange[]=[];
    const record=(field:string,label:string,before:RevisionChange["before"]|undefined,after:RevisionChange["after"]|undefined)=>{
      const a=before===""?null:before??null,b=after===""?null:after??null;
      if(a===b)return;
      const unit=["governmentTotal","ourGovernment","sales"].includes(field)?"원":undefined;
      changes.push({field,label,before:a,after:b,unit});
    };
    if(!old||!next)record("registration","등록 상태",old?"등록됨":null,next?"등록됨":"삭제됨");
    for(const field of Object.keys(projectInfoFields) as Field[]){
      record(field,projectInfoFields[field],old?.[field],next?.[field]);
    }
    record("laborMethod","인건비 계산",old?labor(old):null,next?labor(next):null);
    record("fundingStandard","연구비 기준",old?fundingStandardLabels[old.fundingStandard??"innovation"]:null,next?fundingStandardLabels[next.fundingStandard??"innovation"]:null);
    record("periods","연차",old?periods(old):null,next?periods(next):null);
    return changes.length?[{group:"project-info" as const,projectId,itemId:projectId,label,changes}]:[];
  });
}

export function projectInfoVersions(history:RevisionSave[]):PageVersion[]{
  return history.flatMap(save=>{
    const items=save.revisions?.filter(item=>item.group==="project-info")??[];
    const legacy=!items.length&&(save.target?.startsWith('project:')||save.target==='page-save:projects'||(!save.target&&save.category==='과제정보'));
    if(!items.length&&!legacy)return [];
    return [{id:save.id,updatedAt:save.updatedAt,actor:save.actorName||save.actorEmail||"기록자 정보 없음",items,restored:!!save.restoredFrom,
      ...(legacy?{legacySummary:{title:save.title,detail:save.detail,details:save.details}}:{})}];
  });
}
