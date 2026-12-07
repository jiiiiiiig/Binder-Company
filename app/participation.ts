export type ParticipationKind="현금"|"현물"|"미참여";
export type ParticipationMode=ParticipationKind|"MIX";
export const PARTICIPATION_RANGE_VERSION=1;

export type ParticipationAllocation={kind:ParticipationMode;phaseKinds?:Record<string,ParticipationMode>;monthKinds?:Record<string,ParticipationKind>;rates:Record<string,number>;excluded?:Record<string,boolean>;youthNew?:boolean};
type ParticipationPhase={id?:string;start:string;end:string};
type ParticipationProject={start:string;end:string;phases:ParticipationPhase[];allocations:ParticipationAllocation[]};

export function allocationKindForPhase(allocation:ParticipationAllocation,phaseId?:string){
 return phaseId&&allocation.phaseKinds?.[phaseId]||allocation.kind;
}

export function phaseForMonth(phases:ParticipationPhase[],month:string){
 return phases.find(phase=>month>=phase.start&&month<=phase.end);
}

export function allocationKindForMonth(allocation:ParticipationAllocation,project:Pick<ParticipationProject,"start"|"end"|"phases">,month:string):ParticipationKind{
 if(month<project.start||month>project.end)return "미참여";
 const phase=phaseForMonth(project.phases,month);
 if(!phase)return "미참여";
 const mode=allocationKindForPhase(allocation,phase.id);
 if(mode!=="MIX")return mode;
 const monthKind=allocation.monthKinds?.[month];
 return monthKind==="현물"?"현물":"현금";
}

export function participationRateForMonth(allocation:ParticipationAllocation,project:Pick<ParticipationProject,"start"|"end"|"phases">,month:string){
 if(allocationKindForMonth(allocation,project,month)==="미참여"||allocation.excluded?.[month])return 0;
 // Youth obligation is project-wide. Display and calculations must derive the
 // same effective 100%, even if old records have absent or zero rate keys.
 return allocation.youthNew?100:allocation.rates[month]||0;
}

export function needsParticipationRangeMigration(value:{settings?:{participationRangeVersion?:number}}|null|undefined){
 return (value?.settings?.participationRangeVersion||0)<PARTICIPATION_RANGE_VERSION;
}

export function migrateParticipationRanges<T extends {projects:ParticipationProject[];settings?:Record<string,unknown>&{participationRangeVersion?:number}}>(value:T){
 if(!needsParticipationRangeMigration(value))return {data:value,clearedCount:0};
 let clearedCount=0;
 const projects=value.projects.map(project=>({...project,allocations:project.allocations.map(allocation=>{
  const rates={...allocation.rates};
  Object.keys(rates).forEach(month=>{if((month<project.start||month>project.end)&&rates[month]!==0){rates[month]=0;clearedCount+=1}});
  return {...allocation,rates};
 })}));
 return {data:{...value,projects,settings:{...value.settings,participationRangeVersion:PARTICIPATION_RANGE_VERSION}},clearedCount};
}
