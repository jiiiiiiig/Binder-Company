import tables from './tax-tables.json' with {type:'json'};
import {requireWon,requireMonth,floorRatio} from './money.ts';
import {payrollSettingsForMonth,insuranceForecastForMonth,type EmployeeHrProfile} from './payroll-settings.ts';
export {payrollSettingsForMonth,type PayrollSettings,type EmployeeHrProfile} from './payroll-settings.ts';
import {requireDate} from './retirement.ts';
import {INSURANCE_TYPES,missingInsuranceMessage,resolveEmployeeInsurance,combineContributions,contributionTotals,type InsuranceNotice} from './insurance.ts';
import {isActiveEmploymentMonth} from '../employment.ts';
import type {LaborEmployee} from './labor-engine.ts';

export function validateProfile(profile:EmployeeHrProfile){
 if(!profile.employeeId||!Number.isInteger(profile.version)||profile.version<0)throw new Error('직원 정보를 확인해주세요.');
 if(profile.hireDate)requireDate(profile.hireDate);
 if(profile.lastWorkingDate){requireDate(profile.lastWorkingDate);if(profile.hireDate&&profile.lastWorkingDate<profile.hireDate)throw new Error('퇴사일은 입사일 이후여야 합니다.');}
 for(const [month,s] of Object.entries(profile.effective)){
  requireMonth(month);
  for(const value of [s.mealExempt,s.childcareExempt,s.dependents,s.eligibleChildren])requireWon(value);
  if(s.mealExempt<0||s.childcareExempt<0||s.dependents<1||s.dependents>100||s.eligibleChildren<0||s.eligibleChildren>=s.dependents)
   throw new Error('비과세 금액과 본인 포함 가족 수·공제 대상 자녀 수를 확인해주세요.');
 }
}

export const taxSources={
 current:'https://www.law.go.kr/LSW/flDownload.do?flSeq=169798151',
 previous:'https://www.law.go.kr/flDownload.do?flSeq=127235479&gubun=',
 verified:'2026-10-27',
};

/** Statutory monthly table, 100% withholding only. No external calculator receives employee data. */
export function calculateWithholding(taxableWon:number,dependents:number,eligibleChildren:number,paymentMonth:string){
 requireWon(taxableWon);requireMonth(paymentMonth);
 if(taxableWon<0||!Number.isInteger(dependents)||dependents<1||dependents>100||!Number.isInteger(eligibleChildren)||eligibleChildren<0||eligibleChildren>=dependents)
  throw new Error('과세 급여 또는 가족 수를 확인해주세요.');
 if(paymentMonth<'2024-03')throw new Error('이 지급 월의 공식 세액표가 등록되지 않았습니다.');
 const revision=paymentMonth>='2026-03'?'2026-03':'2024-03',table=tables[revision];
 const familyAmount=(values:number[])=>dependents<=11?values[dependents-1]:values[10]-(values[9]-values[10])*(dependents-11);
 let base=0;
 if(taxableWon>=10_000_000){
  base=familyAmount(table.tenMillion);
  const upper=taxableWon;
  if(upper>87_000_000)base+=31_034_600+floorRatio(BigInt(upper-87_000_000)*45n,100n);
  else if(upper>45_000_000)base+=13_394_600+floorRatio(BigInt(upper-45_000_000)*42n,100n);
  else if(upper>30_000_000)base+=7_394_600+floorRatio(BigInt(upper-30_000_000)*40n,100n);
  else if(upper>28_000_000)base+=6_610_600+floorRatio(BigInt(upper-28_000_000)*98n*40n,10000n);
  else if(upper>14_000_000)base+=1_397_000+floorRatio(BigInt(upper-14_000_000)*98n*38n,10000n);
  else if(upper>10_000_000)base+=25_000+floorRatio(BigInt(upper-10_000_000)*98n*35n,10000n);
 }else if(taxableWon>=770_000){
  const row=table.bands.find(r=>taxableWon>=r[0]*1000&&taxableWon<r[1]*1000);
  if(!row)throw new Error('해당 급여 구간의 세액표가 없습니다.');base=familyAmount(row.slice(2));
 }
 const childCredit=eligibleChildren===0?0:revision==='2026-03'?(eligibleChildren===1?20830:45830+Math.max(0,eligibleChildren-2)*33330):(eligibleChildren===1?12500:29160+Math.max(0,eligibleChildren-2)*25000);
 const calculated=Math.floor(Math.max(0,base-childCredit)/10)*10;
 const incomeTax=calculated<1000?0:calculated,localTax=Math.floor(incomeTax/100)*10;
 return {incomeTax,localTax,revision,forecast:paymentMonth>'2026-12'};
}

export function calculatePayroll(employee:LaborEmployee,month:string,notices:InsuranceNotice[],profile:EmployeeHrProfile|undefined){
 requireMonth(month);
 if(!isActiveEmploymentMonth(employee,month))return {status:'inactive' as const,gross:0,net:0,issues:[] as string[],forecast:false};
 const salary=employee.salaries[month],issues:string[]=[];
 if(salary==null)issues.push('기본급 미입력');
 const gross=salary==null?null:requireWon(Math.round(salary*1000));
 if(profile)validateProfile(profile);
 const settings=payrollSettingsForMonth(profile,month);
 const forecastInput=insuranceForecastForMonth(salary,month,profile,employee.salaries);
 const insurances=INSURANCE_TYPES.map(type=>({type,value:resolveEmployeeInsurance(notices,employee,month,type,forecastInput)}));
 const missingTypes=insurances.filter(x=>x.value.status==='missing').map(x=>x.type);
 if(missingTypes.length)issues.push(missingInsuranceMessage(missingTypes));
 const invalidExemption=gross!==null&&settings.mealExempt+settings.childcareExempt>gross;
 if(invalidExemption)issues.push('비과세 합계가 기본급을 초과합니다.');
 const contributions=combineContributions(insurances.flatMap(x=>x.value.status==='missing'?[]:[x.value.amounts])),totals=contributionTotals(contributions);
 const taxable=gross===null||invalidExemption?null:gross-settings.mealExempt-settings.childcareExempt;
 const tax=taxable===null?null:calculateWithholding(taxable,settings.dependents,settings.eligibleChildren,month);
 const employeeMissing=missingTypes.some(t=>t!=='accident');
 const employeeInsurance=employeeMissing?null:totals.employee,employerInsurance=missingTypes.length?null:totals.employer;
 const net=gross===null||employeeInsurance===null||!tax?null:requireWon(gross-employeeInsurance-tax.incomeTax-tax.localTax);
 const insuranceForecastMonths=[...new Set(insurances.flatMap(x=>x.value.status==='forecast'?x.value.forecastMonths??[month]:[]))].sort();
 return {status:issues.length?'missing' as const:'ready' as const,gross,net,taxable,contributions,missingTypes,employeeInsurance,employerInsurance,insuranceForecastMonths,
  incomeTax:tax?.incomeTax??null,localTax:tax?.localTax??null,revision:tax?.revision,
  forecast:!!tax?.forecast||insurances.some(x=>x.value.status==='forecast'),issues};
}
