import { requireMonth } from "./money.ts";

export function requireDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("정확한 입사일(년·월·일)이 필요합니다.");
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    throw new Error("유효한 날짜가 아닙니다.");
  return value;
}

export type RetirementEligibility = {
  status: "disabled" | "missing-hire-date" | "before-employment" | "left-before-anniversary"
    | "anniversary-after-phase" | "expected" | "eligible";
  includeInPlan: boolean;
  executable: boolean;
  anniversary: string | null;
};

export function retirementEligibility(input: {
  enabled: boolean;
  hireDate?: string;
  hireMonth?: string;
  firstNonWorkingMonth?:string|null;
  /** Actual last working day, NOT Binder's first non-working month. */
  lastWorkingDate?: string | null;
  phaseStart: string;
  phaseEnd: string;
  month: string;
  asOfDate: string;
}): RetirementEligibility {
  const result = (status: RetirementEligibility["status"], anniversary: string | null = null,
    includeInPlan = false, executable = false): RetirementEligibility => ({ status, anniversary, includeInPlan, executable });
  if (!input.enabled) return result("disabled");
  if (!input.hireDate) {
    if(!input.hireMonth)return result('missing-hire-date');
    requireMonth(input.hireMonth);requireMonth(input.month);requireMonth(input.phaseStart);requireMonth(input.phaseEnd);requireDate(input.asOfDate);
    if(input.firstNonWorkingMonth)requireMonth(input.firstNonWorkingMonth);
    const actualLastDay=input.lastWorkingDate?requireDate(input.lastWorkingDate):null;
    const lastMonth=actualLastDay?.slice(0,7)||null;
    const anniversaryMonth=`${Number(input.hireMonth.slice(0,4))+1}${input.hireMonth.slice(4)}`;
    // A recorded hire MONTH is sufficient outside the anniversary month. Never invent a hire day.
    if(input.firstNonWorkingMonth&&input.firstNonWorkingMonth<=anniversaryMonth)return result('left-before-anniversary',anniversaryMonth);
    if(lastMonth&&lastMonth<anniversaryMonth)return result('left-before-anniversary',anniversaryMonth);
    if(input.month<input.hireMonth||input.month<input.phaseStart||input.month>input.phaseEnd||
      (input.firstNonWorkingMonth&&input.month>=input.firstNonWorkingMonth)||(lastMonth&&input.month>lastMonth))return result('before-employment',anniversaryMonth);
    if(anniversaryMonth>input.phaseEnd)return result('anniversary-after-phase',anniversaryMonth);
    const executable=input.asOfDate.slice(0,7)>anniversaryMonth&&input.month<=input.asOfDate.slice(0,7)&&lastMonth!==anniversaryMonth;
    return result(executable?'eligible':'expected',anniversaryMonth,true,executable);
  }
  const hire = requireDate(input.hireDate), asOf = requireDate(input.asOfDate);
  requireMonth(input.month); requireMonth(input.phaseStart); requireMonth(input.phaseEnd);
  if(input.firstNonWorkingMonth)requireMonth(input.firstNonWorkingMonth);
  const lastDay = input.lastWorkingDate ? requireDate(input.lastWorkingDate) : input.firstNonWorkingMonth
    ? new Date(new Date(`${input.firstNonWorkingMonth}-01T00:00:00Z`).getTime()-86400000).toISOString().slice(0,10):null;
  // UTC avoids local DST/zone drift. Feb 29's next-year anniversary is Mar 1.
  const date = new Date(`${hire}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  const anniversary = date.toISOString().slice(0, 10);
  if (lastDay && lastDay < anniversary) return result("left-before-anniversary", anniversary);
  if (input.month < hire.slice(0, 7) || input.month < input.phaseStart || input.month > input.phaseEnd
    || (lastDay && input.month > lastDay.slice(0, 7))) return result("before-employment", anniversary);
  if (anniversary.slice(0, 7) > input.phaseEnd) return result("anniversary-after-phase", anniversary);
  const executable = asOf >= anniversary && input.month <= asOf.slice(0, 7);
  return result(executable ? "eligible" : "expected", anniversary, true, executable);
}
