import { requireMonth, requireWon, sumWon } from "./money.ts";
import { forecastNoticeAmounts, forecastUnbilledNoticeAmounts, type InsuranceForecastInput } from './insurance-forecast.ts';
export type { InsuranceForecastInput } from './insurance-forecast.ts';

export const INSURANCE_TYPES = ["health", "pension", "employment", "accident"] as const;
export type InsuranceType = typeof INSURANCE_TYPES[number];
export const insuranceLabels: Record<InsuranceType, string> = {
  health: "건강·장기요양", pension: "국민연금", employment: "고용보험", accident: "산재보험",
};
export const contributionFields = [
  "employeeHealth", "employerHealth", "employeeCare", "employerCare",
  "employeePension", "employerPension", "employeeEmployment", "employerUnemployment",
  "employerEmploymentSupport", "employerAccident", "employerWageClaim",
] as const;
export type ContributionField = typeof contributionFields[number];
export type Contributions = Record<ContributionField, number>;
export const contributionLabels: Record<ContributionField, string> = {
  employeeHealth: "건강보험 개인", employerHealth: "건강보험 회사",
  employeeCare: "장기요양 개인", employerCare: "장기요양 회사",
  employeePension: "국민연금 개인", employerPension: "국민연금 회사",
  employeeEmployment: "고용보험 개인", employerUnemployment: "고용보험 회사 실업급여",
  employerEmploymentSupport: "고용보험 회사 고안직능", employerAccident: "산재보험 회사",
  employerWageClaim: "임금채권부담금 회사",
};
export function emptyContributions(): Contributions {
  return Object.fromEntries(contributionFields.map(field => [field, 0])) as Contributions;
}

export type NoticeAmounts =
  // Legacy property names retain the raw PDF fields: these bills contain the PERSONAL amounts.
  | { type: "health"; healthBilledTotal: number; careBilledTotal: number }
  | { type: "pension"; employee: number; employer: number }
  | { type: "employment"; employeeUnemployment: number; employerUnemployment: number; employerSupport: number }
  // The parser must explicitly distinguish a combined final bill from its breakdown.
  | { type: "accident"; billedEmployerTotal: number; wageClaimIncluded: number };

export function splitNoticeAmounts(source: NoticeAmounts): { amounts: Contributions; splitRemainder: number } {
  const amounts = emptyContributions();
  const splitRemainder = 0;
  for (const [key, value] of Object.entries(source)) if (key !== "type") requireWon(value as number, key);
  switch (source.type) {
    case "health": {
      // The PDF already lists the employee share; the company owes the same amount again.
      amounts.employeeHealth = amounts.employerHealth = source.healthBilledTotal;
      amounts.employeeCare = amounts.employerCare = source.careBilledTotal;
      break;
    }
    case "pension":
      amounts.employeePension = source.employee;
      amounts.employerPension = source.employer;
      break;
    case "employment":
      amounts.employeeEmployment = source.employeeUnemployment;
      amounts.employerUnemployment = source.employerUnemployment;
      amounts.employerEmploymentSupport = source.employerSupport;
      break;
    case "accident":
      amounts.employerWageClaim = source.wageClaimIncluded;
      amounts.employerAccident = source.billedEmployerTotal - source.wageClaimIncluded;
      break;
  }
  return { amounts, splitRemainder };
}

export function contributionTotals(amounts: Contributions) {
  return {
    employee: sumWon([amounts.employeeHealth, amounts.employeeCare, amounts.employeePension, amounts.employeeEmployment]),
    employer: sumWon([amounts.employerHealth, amounts.employerCare, amounts.employerPension,
      amounts.employerUnemployment, amounts.employerEmploymentSupport, amounts.employerAccident, amounts.employerWageClaim]),
  };
}

export type InsuranceEntry = {
  employeeId: string;
  employeeName: string;
  sourceRow?: string;
  source: NoticeAmounts;
};
export type InsuranceNotice = {
  id: string;
  version: number;
  month: string;
  type: InsuranceType;
  entries: InsuranceEntry[];
  uploadedAt: string;
  /** SHA-256 of the locally selected original; NEVER original bytes or a download URL. */
  sourceHash: string;
};

export function validateNotice(notice: InsuranceNotice): void {
  requireMonth(notice.month);
  if (!notice.id || !Number.isInteger(notice.version) || notice.version < 1
    || !INSURANCE_TYPES.includes(notice.type)) throw new Error("고지 문서 정보를 확인해주세요.");
  const ids = new Set<string>();
  const rows = new Set<string>();
  for (const entry of notice.entries) {
    if (!entry.employeeId || !entry.employeeName.trim() || ids.has(entry.employeeId))
      throw new Error("직원 연결 누락 또는 중복이 있습니다. 자동 적용할 수 없습니다.");
    if (entry.source.type !== notice.type) throw new Error("보험 종류가 일치하지 않습니다.");
    if (entry.sourceRow && (!/^row-[1-9]\d*$/.test(entry.sourceRow) || rows.has(entry.sourceRow)))
      throw new Error("원본 행 연결이 없거나 중복입니다.");
    if (entry.sourceRow) rows.add(entry.sourceRow);
    splitNoticeAmounts(entry.source);
    ids.add(entry.employeeId);
  }
}

export type EntryDiff = {
  kind: "changed" | "added" | "missing";
  employeeId: string;
  employeeName: string;
  changes: { field: ContributionField; label: string; before: number | null; after: number | null }[];
};

export function compareNotices(previous: InsuranceNotice | null, next: InsuranceNotice): EntryDiff[] {
  validateNotice(next);
  if (previous) {
    validateNotice(previous);
    if (previous.month !== next.month || previous.type !== next.type) throw new Error("같은 월·보험 문서만 교체할 수 있습니다.");
  }
  const before = new Map(previous?.entries.map(entry => [entry.employeeId, entry]) || []);
  const after = new Map(next.entries.map(entry => [entry.employeeId, entry]));
  return [...new Set([...before.keys(), ...after.keys()])].flatMap(employeeId => {
    const oldEntry = before.get(employeeId), newEntry = after.get(employeeId);
    const oldAmounts = oldEntry ? splitNoticeAmounts(oldEntry.source).amounts : null;
    const newAmounts = newEntry ? splitNoticeAmounts(newEntry.source).amounts : null;
    const changes = contributionFields.flatMap(field => {
      const oldValue = oldAmounts?.[field] ?? null, newValue = newAmounts?.[field] ?? null;
      if (oldValue === newValue) return [];
      return [{ field, label: contributionLabels[field], before: oldValue, after: newValue }];
    });
    if (!changes.length) return [];
    return [{ kind: !oldEntry ? "added" as const : !newEntry ? "missing" as const : "changed" as const,
      employeeId, employeeName: newEntry?.employeeName || oldEntry!.employeeName, changes }];
  });
}

export type InsuranceResolution =
  | { status: "actual" | "forecast" | "exempt" | "unbilled"; amounts: Contributions; sourceMonth: string; noticeId: string; version: number; forecastMonths?:readonly string[] }
  | { status: "missing"; reason: "no-prior-notice" | "employee-not-in-notice" | "forecast-input-required"; noticeId?: string };

/** Input contains ONLY the committed, current version of each month/type. Never persist forecasts. */
export function resolveInsurance(notices: InsuranceNotice[], employeeId: string, month: string, type: InsuranceType, forecast?: InsuranceForecastInput): InsuranceResolution {
  requireMonth(month);
  const matching = notices.filter(item => item.type === type && item.month <= month);
  const seen = new Set<string>();
  for (const item of matching) {
    validateNotice(item);
    if (seen.has(item.month)) throw new Error("동일 월의 적용 문서가 중복되었습니다.");
    seen.add(item.month);
  }
  const notice = matching.sort((a, b) => b.month.localeCompare(a.month))[0];
  if (!notice) return { status: "missing", reason: "no-prior-notice" };
  const entry = notice.entries.find(item => item.employeeId === employeeId);
  // A later notice omitting an employee is not zero, nor permission to reuse a stale earlier row.
  if (!entry) return { status: "missing", reason: "employee-not-in-notice", noticeId: notice.id };
  // Actual zero, refunds, adjustments and multi-month bills are authoritative. Never
  // validate an optional forecast basis before returning an exact-month actual notice.
  if (notice.month === month) return { status: 'actual', amounts: splitNoticeAmounts(entry.source).amounts,
    sourceMonth: notice.month, noticeId: notice.id, version: notice.version };
  const normal = forecast && forecastNoticeAmounts(entry.source, month, forecast);
  if (!normal) return { status: 'missing', reason: 'forecast-input-required', noticeId: notice.id };
  return { status: 'forecast', amounts: splitNoticeAmounts(normal).amounts,
    sourceMonth: notice.month, noticeId: notice.id, version: notice.version };
}

/** Eligibility is an environment-private, employee-ID setting. Never rewrite uploaded notices. */
export function isInsuranceExempt(employee:{id:string;name?:string;insuranceExemptions?:readonly string[]},type:InsuranceType):boolean {
  return Array.isArray(employee.insuranceExemptions) && employee.insuranceExemptions.includes(type);
}
/** A posted employment/accident bill omitting a staff member establishes no charge
 * for that type/month, including delayed reporting after the joining month.
 * Health/pension keep the initial-month rule. An absent file is never evidence of zero. */
export function isPostedBillUnbilled(notices:InsuranceNotice[],employee:{id:string;name?:string;joined?:string;insuranceExemptions?:readonly string[]},month:string,type:InsuranceType):boolean {
  requireMonth(month);
  if((employee.joined!==month&&type!=='employment'&&type!=='accident')||isInsuranceExempt(employee,type))return false;
  const documents=notices.filter(notice=>notice.month===month&&notice.type===type);
  if(documents.length!==1)return false;
  validateNotice(documents[0]);
  const name=employee.name?.replace(/\s/g,'').toLowerCase();
  if(name&&documents[0].entries.some(entry=>entry.employeeId!==employee.id&&entry.employeeName.replace(/\s/g,'').toLowerCase()===name))return false;
  return !documents[0].entries.some(entry=>entry.employeeId===employee.id);
}
export const isJoiningMonthUnbilled=isPostedBillUnbilled;
const shiftMonth=(month:string,offset:number)=>{
  const date=new Date(month+'-01T00:00:00Z');date.setUTCMonth(date.getUTCMonth()+offset);return date.toISOString().slice(0,7);
};
/** The first unposted month plans the contiguous previously unbilled months plus
 * its own normal charge. Later future months plan one normal month, so an
 * October omission is not charged again in every month after November. */
function forecastOmittedEmployee(notices:InsuranceNotice[],employee:{id:string;name?:string;joined?:string;insuranceExemptions?:readonly string[]},month:string,type:InsuranceType,input?:InsuranceForecastInput):InsuranceResolution|null {
  if((type!=='employment'&&type!=='accident')||!employee.joined||employee.joined>month)return null;
  const prior=notices.filter(n=>n.type===type&&n.month<=month).sort((a,b)=>b.month.localeCompare(a.month))[0];
  if(prior&&(prior.month===month||!isPostedBillUnbilled(notices,employee,prior.month,type)))return null;
  const months=[month];
  if(prior&&shiftMonth(prior.month,1)===month){
    let pending=prior.month;
    while(pending>=employee.joined&&isPostedBillUnbilled(notices,employee,pending,type)){
      months.unshift(pending);pending=shiftMonth(pending,-1);
    }
  }
  const parts:Contributions[]=[];
  for(const current of months){
    const basisWon=current===month?input?.basisWon:input?.basisByMonth?.[current];
    const normal=basisWon===undefined?null:forecastUnbilledNoticeAmounts(type,current,{basisWon});
    if(!normal)return {status:'missing',reason:'forecast-input-required',...(prior?{noticeId:prior.id}:{})};
    parts.push(splitNoticeAmounts(normal).amounts);
  }
  return {status:'forecast',amounts:combineContributions(parts),sourceMonth:prior?.month??month,noticeId:prior?.id??'',version:prior?.version??0,forecastMonths:months};
}
export function resolveEmployeeInsurance(notices:InsuranceNotice[],employee:{id:string;name?:string;joined?:string;insuranceExemptions?:readonly string[]},month:string,type:InsuranceType,forecast?:InsuranceForecastInput):InsuranceResolution {
  requireMonth(month);
  if(isInsuranceExempt(employee,type))return {status:'exempt',amounts:emptyContributions(),sourceMonth:month,noticeId:'',version:0};
  const result=resolveInsurance(notices,employee.id,month,type,forecast);
  if(result.status==='missing'&&result.reason==='employee-not-in-notice'&&isPostedBillUnbilled(notices,employee,month,type)){
    const document=notices.find(notice=>notice.month===month&&notice.type===type)!;
    return {status:'unbilled',amounts:emptyContributions(),sourceMonth:month,noticeId:document.id,version:document.version};
  }
  if(result.status==='missing'&&(result.reason==='no-prior-notice'||result.reason==='employee-not-in-notice')){
    return forecastOmittedEmployee(notices,employee,month,type,forecast)??result;
  }
  return result;
}
export function missingInsuranceMessage(types:readonly InsuranceType[]):string {
  const short:Record<InsuranceType,string>={health:'건강',pension:'연금',employment:'고용',accident:'산재'};
  return types.length?`보험 내역 업로드 필요(${types.map(t=>short[t]).join(',')})`:'';
}

export function combineContributions(parts: Contributions[]): Contributions {
  return Object.fromEntries(contributionFields.map(field => [field, sumWon(parts.map(part => part[field]))])) as Contributions;
}

export function originalAvailable(notice: Pick<InsuranceNotice, "sourceHash">, selectedHashes: readonly string[]): boolean {
  return /^[a-f0-9]{64}$/.test(notice.sourceHash) && selectedHashes.includes(notice.sourceHash);
}
