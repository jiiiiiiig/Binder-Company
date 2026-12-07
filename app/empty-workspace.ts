import type { Data,Line,Project,Status } from './workspace/model';
export type StoredWorkspace=Omit<Data,'projects'>&{projects:(Omit<Project,'status'|'lines'>&{status:Status|'완료';categories?:unknown;lines:(Line&{actual?:number;planned?:number})[]})[]};
/** Only an explicitly initialized new workspace may have no projects. */
export function assertWorkspaceShape(value:unknown):asserts value is StoredWorkspace{
 const stored=value as StoredWorkspace|null|undefined;
 if(!Array.isArray(stored?.projects)||!Array.isArray(stored.employees)||
   (!stored.projects.length&&stored.settings?.emptyWorkspaceVersion!==1)){
  throw new Error('저장 자료의 구조를 확인하지 못했습니다.');
 }
 if(new Set(stored.projects.map((project)=>project?.id)).size!==stored.projects.length||
   stored.projects.some((project)=>!project?.id||!Array.isArray(project.phases)||!project.phases.length)){
  throw new Error('과제 구조를 확인하지 못했습니다.');
 }
}

export function emptyWorkspace(){
 return {employees:[],projects:[],history:[],notifications:[],
  settings:{emptyWorkspaceVersion:1,employmentDepartureVersion:1,participationRangeVersion:1}};
}

// A render-only fallback, never inserted into the workspace or submitted as a
// project. This keeps hooks stable before the first real project is registered.
export function emptyWorkspaceProject(year:number){
 const start=`${year}-01`,end=`${year}-12`;
 return {id:'__empty_workspace__',alias:'',name:'',status:'지원중' as const,role:'주관' as const,
  threeFive:false,lead:'',ourLead:'',number:'',program:'',ministry:'',agency:'',agencyMemo:'',submission:'',payment:'',accounting:'',accountingMemo:'',
  start,end,governmentTotal:0,ourGovernment:0,participants:'',sales:0,employment:0,multiplier:false,fundingStandard:'innovation' as const,
  phases:[{id:'__empty_phase__',label:'',start,end,cashBudget:0,inkindBudget:0,laborCashBudget:0,laborInkindBudget:0,laborCarryoverCashBudget:0,laborChecks:{}}],allocations:[],lines:[]};
}
