import { laborAmountFromSalary, payrollCoverageFromSalary } from "../expense-model.ts";
import { isActiveEmploymentMonth } from "../employment.ts";
import { allocationKindForMonth, participationRateForMonth, type ParticipationAllocation } from "../participation.ts";
import { INSURANCE_TYPES, missingInsuranceMessage, combineContributions, contributionTotals, resolveEmployeeInsurance, type InsuranceNotice } from "./insurance.ts";
import { applyRateWon, requireWon, sumWon } from "./money.ts";
import { retirementEligibility, type RetirementEligibility } from "./retirement.ts";
import {insuranceForecastForMonth,type EffectivePayrollSettings} from './payroll-settings.ts';

export type LaborMethod = "legacy" | "actual-insurance";
export type LaborEmployee = { id: string; name?:string; insuranceExemptions?:readonly string[]; joined: string; left: string | null; salaries: Record<string, number> };
export type LaborProject = {
  id: string; start: string; end: string; status: string; multiplier: boolean;
  laborMethod?: LaborMethod;
  /** Obsolete saved flag; eligibility is now determined by method and employment dates. */
  includeRetirement?: boolean;
  phases: { id?: string; start: string; end: string }[];
  allocations: (ParticipationAllocation & { employeeId: string })[];
};
export type EmploymentDetail = { hireDate?: string; lastWorkingDate?: string | null } & EffectivePayrollSettings;
export type LaborMonthResult = {
  kind: "현금" | "현물" | "미참여";
  rate: number;
  amount: number | null;
  executableAmount: number | null;
  /** Salary-table planning sum only: unresolved insurance contributes zero. */
  payrollAmount?: number | null;
  salary: number;
  employerInsurance: number | null;
  retirement: RetirementEligibility | null;
  forecast: boolean;
  issues: string[];
};

/** One amount selector for the grid, per-person total, project total and export. */
export function calculateLaborMonth(input: {
  project: LaborProject; employee: LaborEmployee; month: string; asOfDate: string;
  notices?: InsuranceNotice[]; employment?: EmploymentDetail;
}): LaborMonthResult {
  const { project, employee, month } = input;
  const allocation = project.allocations.find(row => row.employeeId === employee.id);
  const phase = project.phases.find(row => row.start <= month && month <= row.end);
  const active = isActiveEmploymentMonth(employee, month);
  const rate = active && phase && allocation ? participationRateForMonth(allocation, project, month) : 0;
  const kind = rate && allocation ? allocationKindForMonth(allocation, project, month) : "미참여";
  const result: LaborMonthResult = { kind, rate, amount: 0, executableAmount: 0,
    salary: 0, employerInsurance: 0, retirement: null, forecast: false, issues: [] };
  if (!rate || !phase || !allocation) return result;
  if (rate < 0 || rate > 100) return { ...result, amount: null, executableAmount: null, issues: ["참여율 범위 확인 필요"] };
  const salaryThousands = employee.salaries[month];
  if (salaryThousands == null) return { ...result, amount: null, executableAmount: null, issues: ["기본급 미입력"] };
  result.salary = requireWon(Math.round(salaryThousands * 1000));
  const retirement = retirementEligibility({ enabled: project.laborMethod === "actual-insurance" || project.multiplier, hireMonth:employee.joined,firstNonWorkingMonth:employee.left, ...input.employment,
    phaseStart: phase.start, phaseEnd: phase.end, month, asOfDate: input.asOfDate });
  if (project.laborMethod !== "actual-insurance") {
    const amount = laborAmountFromSalary(salaryThousands, rate, project.multiplier);
    // Retirement changes the 1.1x evidence limit, never its fixed payment amount.
    return { ...result, retirement, amount, executableAmount: amount };
  }
  const forecastInput=insuranceForecastForMonth(salaryThousands,month,input.employment,employee.salaries);
  const insurance = INSURANCE_TYPES.map(type => ({ type, value: resolveEmployeeInsurance(input.notices || [], employee, month, type,forecastInput) }));
  const missing=insurance.filter(item=>item.value.status==='missing').map(item=>item.type);
  const issues = missing.length?[missingInsuranceMessage(missing)]:[];
  const insuranceForecast = insurance.some(item => item.value.status === "forecast") || month > input.asOfDate.slice(0, 7);
  if (retirement.status === "missing-hire-date") issues.push("퇴직급여 계산을 위한 정확한 입사일 필요");
  const contributions = combineContributions(insurance.flatMap(item => item.value.status === "missing" ? [] : [item.value.amounts]));
  const employerInsurance = contributionTotals(contributions).employer;
  if (issues.length) return { ...result, amount: null, executableAmount: null, employerInsurance: null, retirement, forecast:insuranceForecast, issues,
    payrollAmount:retirement.status==='missing-hire-date'?null:applyRateWon(requireWon((result.salary+employerInsurance)*12+(retirement.includeInPlan?result.salary:0)),rate,1200) };
  const forecast = insuranceForecast || (retirement.includeInPlan && !retirement.executable);
  // Preserve the fractional /12 until the final one-won floor, not one floor per component.
  const basisTimes12 = requireWon((result.salary + employerInsurance) * 12 + (retirement.includeInPlan ? result.salary : 0));
  const amount = applyRateWon(basisTimes12, rate, 1200);
  const executableBasisTimes12 = requireWon((result.salary + employerInsurance) * 12 + (retirement.executable ? result.salary : 0));
  const executableAmount = insuranceForecast ? null : applyRateWon(executableBasisTimes12, rate, 1200);
  return { ...result, amount, executableAmount, employerInsurance, retirement, forecast };
}

export function aggregateLabor(results: LaborMonthResult[]) {
  const issues = results.flatMap(row => row.issues);
  // Never show a partial sum as the full cost when a prerequisite is missing.
  if (results.some(row => row.amount === null)) return { cash: null, inkind: null, total: null, forecast: true, issues };
  const cash = sumWon(results.filter(row => row.kind === "현금").map(row => row.amount!));
  const inkind = sumWon(results.filter(row => row.kind === "현물").map(row => row.amount!));
  return { cash, inkind, total: sumWon([cash, inkind]), forecast: results.some(row => row.forecast), issues };
}

/** Basic-pay coverage never uses employer insurance or retirement to offset other employees' shortfall. */
export function employeeSalaryCoverage(employee: LaborEmployee, projects: LaborProject[], month: string) {
  if (!isActiveEmploymentMonth(employee, month)) return { cash: 0, inkind: 0, uncovered: 0 };
  const entries = projects.filter(project => project.status === "참여중" || project.status === "수행완료").flatMap(project => {
    const allocation = project.allocations.find(row => row.employeeId === employee.id);
    if (!allocation) return [];
    const participationRate = participationRateForMonth(allocation, project, month);
    const kind = allocationKindForMonth(allocation, project, month);
    return kind === "미참여" || !participationRate ? [] : [{ kind: kind === "현금" ? "cash" as const : "inkind" as const, participationRate }];
  });
  return payrollCoverageFromSalary(employee.salaries[month] || 0, entries);
}

export function summarizePayrollMonth<P extends LaborProject,E extends LaborEmployee>(input: {
  employees: E[];
  projects: P[];
  month: string;
  laborFor: (project: P, employee: E, month: string) => LaborMonthResult;
}) {
  const { employees, month, laborFor } = input;
  const projects = input.projects.filter(project => project.status === "참여중" || project.status === "수행완료");
  const results: LaborMonthResult[] = [];
  let total = 0, uncovered = 0;
  for (const employee of employees) {
    if (!isActiveEmploymentMonth(employee, month)) continue;
    total += employee.salaries[month] || 0;
    uncovered += employeeSalaryCoverage(employee, projects, month).uncovered;
    for (const project of projects) {
      const allocation = project.allocations.find(item => item.employeeId === employee.id);
      if (!allocation || !participationRateForMonth(allocation, project, month)) continue;
      results.push(laborFor(project, employee, month));
    }
  }
  const amountFor=(row:LaborMonthResult)=>row.amount??row.payrollAmount??null;
  const sumKind=(kind:'현금'|'현물')=>{
    const selected=results.filter(row=>row.kind===kind);
    return selected.some(row=>amountFor(row)===null)?null:sumWon(selected.map(row=>amountFor(row)!));
  };
  const cash=sumKind('현금'),inkind=sumKind('현물');
  return { total, uncovered, cash, inkind, forecast:results.some(row=>row.forecast),issues:results.flatMap(row=>row.issues),
    insuranceZeroApplied:results.some(row=>row.amount===null&&row.payrollAmount!=null) };
}
