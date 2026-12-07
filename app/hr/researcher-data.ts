import {monthsInRange} from '../timeline.ts';
import {isActiveEmploymentMonth} from '../employment.ts';
import {allocationKindForMonth} from '../participation.ts';
import {calculateLaborMonth,type LaborEmployee,type LaborProject} from './labor-engine.ts';
import {calculatePayroll,type EmployeeHrProfile} from './payroll.ts';
import {INSURANCE_TYPES,resolveEmployeeInsurance,combineContributions,contributionTotals,type InsuranceNotice} from './insurance.ts';
import {applyRateWon} from './money.ts';
import {insuranceForecastForMonth} from './payroll-settings.ts';
import {retirementEligibility} from './retirement.ts';
export type ResearcherCellState='confirmed'|'forecast'|'inactive'|'missing';
export type ResearcherCell={value?:number|string;formula?:string;cached?:number;state?:ResearcherCellState};
export type ResearcherBlock={employeeId:string;name:string;classification:string;cells:ResearcherCell[][]};
function dependentState(states:ResearcherCellState[]):ResearcherCellState{
 return states.includes('missing')?'missing':states.includes('forecast')?'forecast':'confirmed';
}
export function researcherData(input:{project:LaborProject&{alias:string};phase:{start:string;end:string;label:string};employees:(LaborEmployee&{name:string})[];notices:InsuranceNotice[];profiles:EmployeeHrProfile[];asOfDate:string;final:boolean}){
 const {project,phase}=input,months=monthsInRange(phase.start,phase.end);
 if(months.length>12)throw new Error('이 양식은 연차당 최대 12개월입니다. 12개월을 넘는 연차는 분할 양식이 필요합니다.');
 const issues:string[]=[],warnings:string[]=[],blocks:ResearcherBlock[]=[];
 const actual=project.laborMethod==='actual-insurance',includeCompanyInsurance=actual||project.multiplier;
 for(const employee of input.employees){
  const allocation=project.allocations.find(a=>a.employeeId===employee.id);
  const activeMonths=months.map(month=>!!allocation&&isActiveEmploymentMonth(employee,month)&&!allocation.excluded?.[month]&&allocationKindForMonth(allocation,project,month)!=='미참여');
  if(!activeMonths.some(Boolean))continue;
  const profile=input.profiles.find(p=>p.employeeId===employee.id),results=months.map(month=>calculateLaborMonth({project,employee,month,asOfDate:input.asOfDate,notices:input.notices,employment:profile}));
  const cells:ResearcherCell[][]=[];
  for(let i=0;i<months.length;i++){
   const result=results[i],month=months[i],values:Array<ResearcherCell>=Array.from({length:8},()=>({state:'inactive'}));
   if(!activeMonths[i]){cells.push(values);continue;}
   const baseState:ResearcherCellState=month>input.asOfDate.slice(0,7)?'forecast':'confirmed';
   for(const issue of result.issues)issues.push(`${employee.name} ${month}: ${issue}`);
   // The labor engine correctly short-circuits a 0% payment. The export still
   // needs that employee's salary and retirement information for the active month.
   const retirementPhase=project.phases.find(item=>item.start<=month&&month<=item.end)!;
   const retirement=result.retirement??retirementEligibility({enabled:includeCompanyInsurance,hireMonth:employee.joined,firstNonWorkingMonth:employee.left,...profile,phaseStart:retirementPhase.start,phaseEnd:retirementPhase.end,month,asOfDate:input.asOfDate});
   const retirementMissing=retirement.status==='missing-hire-date';
   if(retirementMissing)issues.push(`${employee.name} ${month}: 퇴직급여 계산을 위한 정확한 입사일 필요`);
   if(input.final&&result.forecast)issues.push(`${employee.name} ${month}: 실제 고지내역 필요`);
   if(input.final&&retirement.includeInPlan&&!retirement.executable)issues.push(`${employee.name} ${month}: 퇴직급여 실제 1주년 전`);
   const payroll=calculatePayroll(employee,month,input.notices,profile);
   if(payroll.status!=='ready')for(const issue of payroll.issues)issues.push(`${employee.name} ${month}: ${issue}`);
   if(input.final&&payroll.forecast)issues.push(`${employee.name} ${month}: 급여대장 실제 고지내역 필요`);
   const forecastInput=insuranceForecastForMonth(employee.salaries[month],month,profile,employee.salaries);
   const insurance=INSURANCE_TYPES.map(type=>resolveEmployeeInsurance(input.notices,employee,month,type,forecastInput));
   values[0]={value:payroll.gross??'확인 필요',state:payroll.gross===null?'missing':baseState};
   values[1]={value:payroll.net??'확인 필요',state:payroll.net===null?'missing':payroll.forecast?'forecast':baseState};
   let employerInsurance:number|null=0;
   // A 1x payment basis does not mean the employee's actual insurance bill is zero.
   if(insurance.some(x=>x.status==='missing')){values[2]={value:'확인 필요',state:'missing'};employerInsurance=null;}
   else{
    const c=combineContributions(insurance.flatMap(x=>x.status==='missing'?[]:[x.amounts]));
    employerInsurance=contributionTotals(c).employer;
    // Five visible components, including wage claim in accident. Preserve the requested formula.
    values[2]={formula:[c.employerHealth,c.employerCare,c.employerPension,c.employerUnemployment+c.employerEmploymentSupport,c.employerAccident+c.employerWageClaim].join('+'),cached:contributionTotals(c).employer,state:insurance.some(x=>x.status==='forecast')?'forecast':baseState};
   }
   values[3]=retirementMissing||retirement.includeInPlan&&payroll.gross===null?{value:'확인 필요',state:'missing'}:retirement.includeInPlan?{formula:'{gross}/12',cached:payroll.gross!/12,state:retirement.executable?baseState:'forecast'}:{value:0,state:baseState};
   values[4]={value:result.rate/100,state:Number.isFinite(result.rate)&&result.rate>=0&&result.rate<=100?baseState:'missing'};
   // The limit and RCMS payment are separate: 1.1x keeps actual company insurance
   // in the limit while payment retains the existing thousand-won-floored rule.
   const limit=result.rate===0?0:actual?result.amount:payroll.gross===null?null:!includeCompanyInsurance?applyRateWon(result.salary,result.rate):retirementMissing||employerInsurance===null?null:applyRateWon((result.salary+employerInsurance)*12+(retirement.includeInPlan?result.salary:0),result.rate,1200);
   const limitState=result.rate===0?baseState:dependentState(includeCompanyInsurance?[values[0].state!,values[2].state!,values[3].state!,values[4].state!]:[values[0].state!,values[4].state!]);
   values[5]=limit===null?{value:'확인 필요',state:'missing'}:result.rate===0?{value:0,state:limitState}:{formula:includeCompanyInsurance?'ROUNDDOWN(({gross}+{insurance}+{retirement})*{rate},0)':'ROUNDDOWN({gross}*{rate},0)',cached:limit,state:limitState};
   const paymentState=result.rate===0?baseState:actual?dependentState([limitState,result.forecast?'forecast':baseState]):dependentState([values[0].state!,values[4].state!]);
   const payment:ResearcherCell=result.amount===null?{value:'확인 필요',state:'missing'}:result.rate===0?{value:0,state:paymentState}:{formula:actual?'{amount}':`ROUNDDOWN({gross}*${project.multiplier?'1.1':'1'}*{rate},-3)`,cached:result.amount,state:paymentState};
   if(limit!==null&&result.amount!==null&&result.amount>limit)warnings.push(`${employee.name} ${month}: 기존 방식 지급액이 보험료 합산 한도액보다 ${result.amount-limit}원 큽니다. 지급액을 임의로 바꾸지 않았습니다.`);
   // User-confirmed: RCMS rows contain the full participation-calculated amount,
   // independent of phase.laborChecks. C budget cells reference these R totals.
   const kind=allocationKindForMonth(allocation!,project,month);
   values[6]=kind==='현금'?payment:{value:0,state:baseState};
   values[7]=kind==='현물'?payment:{value:0,state:baseState};
   cells.push(values);
  }
  blocks.push({employeeId:employee.id,name:employee.name,classification:allocation?.youthNew?'청년의무고용':'',cells});
 }
 if(!blocks.length)throw new Error('선택한 연차에 참여 인력이 없습니다.');
 if(input.final&&issues.length)throw new Error(`최종본은 확인이 필요합니다. ${[...new Set(issues)].slice(0,12).join(' / ')}`);
 return {title:`${project.alias} · ${phase.label} (${phase.start}~${phase.end})${input.final?' · 최종':' · 예상/검토용'}`,months,blocks,issues:[...new Set(issues)],warnings:[...new Set(warnings)],legacy:!actual,multiplier:project.multiplier};
}
