import {applyPatches,diffData,valueAt,type DataPatch,type PathToken} from "./collaboration.ts";
import {collectWorkspaceRevisions,matchesRevisionScope,type RevisionSave,type RevisionScope,type RevisionChange,type ItemRevision} from "./workspace-revisions.ts";
import {categoriesFor} from "./expense-model.ts";

type Workspace = Parameters<typeof collectWorkspaceRevisions>[0];
type Project = Workspace["projects"][number];
type Area = RevisionScope["area"];
export type SavedPageChange = {projectId:string;area:Area;patches:DataPatch[]};
const sharedBudget = ["laborCashBudget","laborInkindBudget","laborCarryoverCashBudget"] as const;
const expenseBudget = ["cashBudget","inkindBudget",...sharedBudget] as const;
const allocationFields = ["kind","youthNew","prohibited","phaseKinds","monthKinds","rates","excluded"] as const;
const lineFields = ["id","phaseId","category","title","cash","inkind","carryoverCash","executed","evidence","memo"] as const;
const select = <T extends object,K extends keyof T>(record:T,fields:readonly K[]) =>
  Object.fromEntries(fields.filter(key=>Object.hasOwn(record,key)).map(key=>[key,record[key]])) as Pick<T,K>;
function same(left:unknown,right:unknown):boolean {
  if(left===right)return true;
  if(Array.isArray(left)||Array.isArray(right)){
    return Array.isArray(left)&&Array.isArray(right)&&left.length===right.length&&left.every((value,index)=>same(value,right[index]));
  }
  if(!left||!right||typeof left!=="object"||typeof right!=="object")return false;
  const a=left as Record<string,unknown>,b=right as Record<string,unknown>;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&same(a[key],b[key]));
}

function pageValues(project:Project,area:Area){
  const phases=project.phases.map(phase=>area==="expense"
    ?select(phase,["id",...expenseBudget])
    :select(phase,["id",...sharedBudget,"laborChecks"]));
  if(area==="expense")return {phases,lines:project.lines.map(line=>select(line,lineFields))};
  return {
    phases,
    allocations:project.allocations.map(allocation=>select(allocation,["employeeId",...allocationFields])),
    ...select(project,["laborMethod"]),
  };
}

// Store reversible input changes in the same transaction as the save. Keep computed totals,
// payroll, files and unrelated project settings out of the restore payload.
export function collectPageChanges(before:Workspace,after:Workspace):SavedPageChange[]{
  const changes:SavedPageChange[]=[];
  const oldProjects=new Map(before.projects.map(project=>[project.id,project]));
  for(const project of after.projects){
    const previous=oldProjects.get(project.id);
    if(!previous)continue;
    for(const area of ["expense","labor"] as const){
      const patches=diffData(pageValues(previous,area),pageValues(project,area));
      if(area==="labor"&&!same(previous.youthSlots,project.youthSlots)){
        patches.push({path:[prop("youthSlots")],before:previous.youthSlots,after:project.youthSlots});
      }
      if(patches.length)changes.push({projectId:project.id,area,patches});
    }
  }
  return changes;
}

const prop=(key:string):PathToken=>({type:"property",key});
const row=(key:string,value:string):PathToken=>({type:"key",key,value});
const property=(token:PathToken|undefined)=>token?.type==="property"?token.key:undefined;
const ownKey=(key:string)=>key!=="__proto__"&&key!=="constructor"&&key!=="prototype";
function safePath(path:PathToken[],area:Area){
  if(!path.length||path.some(token=>token.type==="property"&&!ownKey(token.key)))return false;
  const [group,item,field,month,flag]=path;
  const name=property(field);
  if(group.type!=="property")return false;
  if(group.key==="lines"&&area==="expense"){
    return item?.type==="key"&&item.key==="id"&&(path.length===2||(path.length===3&&lineFields.some(key=>key!=="id"&&key===name)));
  }
  if(group.key==="phases"&&item?.type==="key"&&item.key==="id"){
    if(area==="expense")return path.length===3&&expenseBudget.some(key=>key===name);
    if(path.length===3&&sharedBudget.some(key=>key===name))return true;
    return name==="laborChecks"&&(path.length===3||(/^\d{4}-\d{2}$/.test(property(month)??"")&&(path.length===4||(path.length===5&&(property(flag)==="cash"||property(flag)==="inkind")))));
  }
  if(area!=="labor")return false;
  if(group.key==="laborMethod"||group.key==="youthSlots")return path.length===1;
  if(group.key!=="allocations"||item?.type!=="key"||item.key!=="employeeId")return false;
  if(path.length===2)return true;
  if(!allocationFields.some(key=>key===name))return false;
  return path.length===3||(path.length===4&&["rates","excluded","phaseKinds","monthKinds"].includes(name??"")&&month?.type==="property");
}

function legacyPath(item:ItemRevision,change:RevisionChange):PathToken[]|null{
  const {field,month}=change;
  if(item.group==="expense-line"&&lineFields.some(key=>key!=="id"&&key!=="category"&&key!=="phaseId"&&key===field)){
    return [prop("lines"),row("id",item.itemId),prop(field)];
  }
  if(item.group==="expense-budget"||item.group==="labor-budget"){
    const prefix=[prop("phases"),row("id",item.itemId)];
    if(month&&(field==="cash"||field==="inkind"))return [...prefix,prop("laborChecks"),prop(month),prop(field)];
    return [...prefix,prop(field)];
  }
  if(item.group==="labor-person"){
    const prefix=[prop("allocations"),row("employeeId",item.itemId)];
    if(field.startsWith("phaseKind:"))return [...prefix,prop("phaseKinds"),prop(field.slice("phaseKind:".length))];
    if(month&&(field==="rate"||field==="excluded"||field==="monthKind")){
      return [...prefix,prop(field==="rate"?"rates":field==="monthKind"?"monthKinds":"excluded"),prop(month)];
    }
    return [...prefix,prop(field)];
  }
  return item.group==="labor-settings"&&field==="method"?[prop("laborMethod")]:null;
}

const isSharedBudget=(item:ItemRevision,change:RevisionChange)=>
  item.group==="labor-budget"&&sharedBudget.some(field=>field===change.field);

export function pageRevisionItems(save:RevisionSave,scope:RevisionScope){
  return (save.revisions??[]).filter(item=>item.projectId===scope.projectId).flatMap(item=>{
    const changes=item.changes.filter(change=>matchesRevisionScope(item,scope)||(scope.area==="expense"&&isSharedBudget(item,change)));
    return changes.length?[{...item,changes}]:[];
  });
}

function undoLegacy(project:Project,save:RevisionSave,scope:RevisionScope){
  let restored=project;
  for(const item of pageRevisionItems(save,scope)){
    for(const change of item.changes){
      const path=legacyPath(item,change);
      if(!path||!safePath(path,scope.area))return null;
      const current=valueAt(restored,path);
      if(current===undefined&&path[0]?.type==="property"&&["lines","phases","allocations"].includes(path[0].key)&&!valueAt(restored,path.slice(0,2)))return null;
      const group=path[0].type==="property"?path[0].key:"";
      const field=change.field;
      const expected=group==="laborMethod"?(current==="actual-insurance"?"4대보험 실비":"급여 기준")
        :field==="rate"?current??0
        :typeof change.after==="boolean"?current??false
        :field==="memo"?current||null:current??null;
      if(!same(expected,change.after))return null;
      if(change.before===null&&!["memo","monthKind"].includes(field))return null;
      const before=group==="laborMethod"?(change.before==="4대보험 실비"?"actual-insurance":"legacy")
        :field==="memo"?change.before??"":change.before??undefined;
      const parentPath=path.slice(0,-1);
      if(parentPath.length&&!valueAt(restored,parentPath)){
        if(path.length===5&&property(path[2])==="laborChecks"){
          restored=applyPatches(restored,[{path:parentPath,before:undefined,after:{cash:false,inkind:false}}]);
        }else if(path.length===4&&group==="allocations"){
          if(before===undefined)continue;
          restored=applyPatches(restored,[{path:parentPath,before:undefined,after:{}}]);
        }else return null;
      }
      restored=applyPatches(restored,[{path,before:current,after:before}]);
    }
  }
  return restored;
}

export type PageVersion = {id:string;updatedAt:string;actor:string;items:ItemRevision[];restored:boolean;initial?:boolean;legacySummary?:{title?:string;detail?:string;details?:string[]}};
const initialVersionId=(id:string)=>`page-history-start:${id}`;
export function pageVersions(history:RevisionSave[],scope:RevisionScope):PageVersion[]{
  const versions:PageVersion[]=history.flatMap(save=>{
    const items=pageRevisionItems(save,scope);
    const touched=save.pageChanges?.some(change=>change.projectId===scope.projectId&&change.area===scope.area);
    return items.length||touched?[{
      id:save.id,updatedAt:save.updatedAt,actor:save.actorName||save.actorEmail||"기록자 정보 없음",items,restored:!!save.restoredFrom,
    }]:[];
  });
  const oldest=versions.at(-1);
  if(oldest)versions.push({id:initialVersionId(oldest.id),updatedAt:oldest.updatedAt,actor:"첫 기록 직전",items:oldest.items,restored:false,initial:true});
  return versions;
}

export function previewPageVersion<T extends Workspace>(workspace:T,history:RevisionSave[],scope:RevisionScope,versionId:string){
  const project=workspace.projects.find(item=>item.id===scope.projectId);
  const versions=pageVersions(history,scope);
  const selected=versions.find(version=>version.id===versionId);
  if(!project||!selected)return null;
  const target=selected.initial?versions.at(-2):selected;
  const index=history.findIndex(save=>save.id===target?.id);
  if(index<0)return null;
  const boundary=index+(selected.initial?1:0);
  let restored:Project=project;
  let partialLegacy=false;
  for(const save of history.slice(0,boundary)){
    // A summary-only save may contain changes with no recorded previous value.
    if(!save.pageChanges&&!save.revisions)return null;
    if(!save.pageChanges){
      const legacy=undoLegacy(restored,save,scope);
      if(!legacy)return null;
      partialLegacy=true;
      restored=legacy;
      continue;
    }
    const entry=save.pageChanges.find(change=>change.projectId===scope.projectId&&change.area===scope.area);
    if(!entry)continue;
    for(const patch of [...entry.patches].reverse()){
      if(!safePath(patch.path,scope.area)||!same(valueAt(restored,patch.path),patch.after))return null;
      const group=property(patch.path[0]);
      if(group==="allocations"&&patch.path.length===2&&patch.before!==undefined){
        const token=patch.path[1],before=patch.before as Record<string,unknown>;
        if(token.type!=="key"||!before||typeof before!=="object"||Array.isArray(before)||before.employeeId!==token.value||
          !workspace.employees.some(employee=>employee.id===token.value)||
          Object.keys(before).some(key=>key!=="employeeId"&&!allocationFields.some(field=>field===key)))return null;
      }
      if((group==="phases"||group==="allocations"||group==="lines")&&patch.path.length>2&&!valueAt(restored,patch.path.slice(0,2)))return null;
      if(patch.path.length>1&&!valueAt(restored,patch.path.slice(0,-1)))return null;
      restored=applyPatches(restored,[{path:patch.path,before:patch.after,after:patch.before}]);
    }
  }
  const data={...workspace,projects:workspace.projects.map(item=>item.id===scope.projectId?restored:item)} as T;
  if(scope.area==="expense"){
    const knownPhases=new Set(restored.phases.map(phase=>phase.id));
    const categories=new Set(categoriesFor(restored.fundingStandard)?.map(category=>category.key));
    const previousLines=new Map(project.lines.map(line=>[line.id,line]));
    if(restored.lines.some(line=>{
      const previous=previousLines.get(line.id);
      return (line.phaseId&&!knownPhases.has(line.phaseId)&&previous?.phaseId!==line.phaseId)||
        (!categories.has(line.category)&&previous?.category!==line.category);
    }))return null;
  }
  if(scope.area==="labor"&&!same(project.youthSlots,restored.youthSlots)){
    const employees=new Set(workspace.employees.map(employee=>employee.id));
    if(restored.youthSlots?.some(slot=>slot.assignments.some(assignment=>assignment.employeeId&&!employees.has(assignment.employeeId))))return null;
  }
  const patches=diffData(project,restored,[prop("projects"),row("id",project.id)]);
  const youthSlotPath=[prop("projects"),row("id",project.id),prop("youthSlots")];
  const scopedPatches=patches.filter(patch=>property(patch.path[2])!=="youthSlots");
  if(!same(project.youthSlots,restored.youthSlots))scopedPatches.push({path:youthSlotPath,before:project.youthSlots,after:restored.youthSlots});
  if(scopedPatches.some(patch=>!safePath(patch.path.slice(2),scope.area)))return null;
  return {data,patches:scopedPatches,partialLegacy};
}

export type RevisionHighlight = (group:ItemRevision["group"],itemId:string,field?:string,month?:string)=>boolean;
export function revisionHighlights(items:ItemRevision[]):RevisionHighlight {
  const byItem=new Map(items.map(item=>[JSON.stringify([item.group,item.itemId]),item.changes]));
  return (group,id,field,month)=>byItem.get(JSON.stringify([group,id]))?.some(change=>
    (!field||change.field===field)&&(!month||change.month===month))??false;
}
