import type {ParticipationAllocation} from './participation.ts';
import {monthsInRange} from './timeline.ts';

export type EditableAllocation=Omit<ParticipationAllocation,'monthKinds'>&{employeeId:string;prohibited?:boolean;monthKinds?:Record<string,'현금'|'현물'>};
type Project={start:string;end:string;phases?:{id?:string;start:string;end:string}[];allocations:EditableAllocation[]};
export type AllocationChange=Partial<EditableAllocation>|((current:EditableAllocation,project:Project)=>Partial<EditableAllocation>);

/** An employee can be added while another editor is creating a project. Create
 * their missing participation row on an explicit edit, without changing other people. */
export function editProjectAllocation<T extends Project>(project:T,employeeId:string,change:AllocationChange):Omit<T,'allocations'>&{allocations:EditableAllocation[]}{
 const matches=project.allocations.filter(row=>row.employeeId===employeeId);
 if(matches.length>1)throw Error('중복된 직원 참여정보를 확인해주세요.');
 const existing=matches[0],current=existing??{employeeId,kind:'미참여' as const,youthNew:false,rates:Object.fromEntries(monthsInRange(project.start,project.end).map(month=>[month,0]))};
 const patch=typeof change==='function'?change(current,project):change;
 const next={...current,...patch,employeeId};
 return {...project,allocations:existing?project.allocations.map(row=>row===existing?next:row):[...project.allocations,next]};
}

export function participationRateChange(current:EditableAllocation,project:Pick<Project,'start'|'end'>,month:string,value:number){
 if(!Number.isFinite(value))throw Error('참여율을 숫자로 입력해주세요.');
 const sequence=monthsInRange(project.start,project.end),index=sequence.indexOf(month);
 if(index<0)throw Error('과제 참여기간 밖의 월입니다. 과제기간과 연차를 확인해주세요.');
 const rates={...current.rates},previous=rates[month]||0;
 rates[month]=Math.max(0,value);
 for(let i=index+1;i<sequence.length&&rates[sequence[i]]===previous;i++)rates[sequence[i]]=Math.max(0,value);
 return {rates};
}
