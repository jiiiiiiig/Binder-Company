type NumberingWorkspace={
 employees:{id:string}[];
 projects?:{allocations?:{employeeId:string}[]}[];
 settings?:{nextEmployeeNumber?:number};
 history?:{target?:string;revisions?:{group:string;itemId:string}[];pageChanges?:{patches?:{path:{type:string;key?:string;value?:string}[]}[]}[]}[];
};
const integer=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=1&&value<Number.MAX_SAFE_INTEGER;
/** New employee numbers only. Existing employee IDs and their financial links are untouched. */
export function allocateEmployeeNumber(workspace:NumberingWorkspace,reservedIds:readonly string[]=[],minimum=1){
 if(!integer(minimum)||workspace.settings?.nextEmployeeNumber!==undefined&&!integer(workspace.settings.nextEmployeeNumber))throw Error('자동 사번 설정을 확인해주세요. 기존 사번은 변경하지 않았습니다.');
 let next=Math.max(minimum,workspace.settings?.nextEmployeeNumber??1);
 const reserve=(id:string)=>{
  const match=String(id).match(/^(?:A)?(\d+)$/i);if(!match)return;
  const number=Number(match[1]);if(!Number.isSafeInteger(number)||number>=Number.MAX_SAFE_INTEGER-1)throw Error('자동 사번 범위를 확인해주세요.');
  next=Math.max(next,number+1);
 };
 workspace.employees.forEach(employee=>reserve(employee.id));reservedIds.forEach(reserve);
 workspace.projects?.forEach(project=>project.allocations?.forEach(item=>reserve(item.employeeId)));
 for(const save of workspace.history??[]){
  if(save.target?.startsWith('employee:'))reserve(save.target.slice('employee:'.length));
  save.revisions?.filter(item=>item.group==='labor-person').forEach(item=>reserve(item.itemId));
  for(const page of save.pageChanges??[])for(const patch of page.patches??[])for(const token of patch.path)if(token.type==='key'&&token.key==='employeeId'&&token.value)reserve(token.value);
 }
 if(!integer(next)||!integer(next+1))throw Error('자동 사번 범위를 확인해주세요.');
 return {id:String(next),nextEmployeeNumber:next+1};
}
