import {latestEffective,requireMonth,requireWon} from './money.ts';
import type {InsuranceForecastInput} from './insurance-forecast.ts';

export type PayrollSettings={mealExempt:number;childcareExempt:number;dependents:number;eligibleChildren:number};
export type EffectivePayrollSettings={effective?:Record<string,PayrollSettings>;employeeId?:string;version?:number};
export type EmployeeHrProfile={employeeId:string;version:number;hireDate?:string;lastWorkingDate?:string|null;effective:Record<string,PayrollSettings>};

export function payrollSettingsForMonth(profile:EffectivePayrollSettings|undefined,month:string):PayrollSettings{
 requireMonth(month);
 const saved=profile?.effective&&latestEffective(profile.effective,month)?.value;
 // A deliberately saved zero is an override, not a missing value.
 return saved?{...saved}:{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0};
}

/** The estimated insurance basis is shared by payroll, project labor and export.
 * It is not a replacement for the insurer's reported remuneration or an actual notice. */
export function insuranceForecastForMonth(salaryThousands:number|undefined,month:string,profile?:EffectivePayrollSettings,salaryHistory?:Readonly<Record<string,number>>):InsuranceForecastInput|undefined{
 requireMonth(month);
 if(salaryThousands==null)return undefined;
 const gross=requireWon(Math.round(salaryThousands*1000));
 const settings=payrollSettingsForMonth(profile,month);
 if(gross<0||!Number.isSafeInteger(settings.mealExempt)||!Number.isSafeInteger(settings.childcareExempt)
  ||settings.mealExempt<0||settings.childcareExempt<0||settings.mealExempt+settings.childcareExempt>gross)return undefined;
 const basisWon=gross-settings.mealExempt-settings.childcareExempt;
 if(!salaryHistory)return {basisWon};
 const basisByMonth:Record<string,number>={[month]:basisWon};
 for(const [prior,salary] of Object.entries(salaryHistory)){
  if(prior>=month||!/^\d{4}-(0[1-9]|1[0-2])$/.test(prior))continue;
  const input=insuranceForecastForMonth(salary,prior,profile);
  if(input)basisByMonth[prior]=input.basisWon;
 }
 return {basisWon,basisByMonth};
}
