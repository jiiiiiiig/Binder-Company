import type { BinderAccessRole } from "../access-control.ts";
import { isActiveEmploymentMonth } from "../employment.ts";
import { participationRateForMonth } from "../participation.ts";
import { INSURANCE_TYPES, insuranceLabels, isInsuranceExempt,isJoiningMonthUnbilled,originalAvailable, type InsuranceNotice } from "./insurance.ts";
import type { LaborEmployee, LaborProject } from "./labor-engine.ts";

export function canManageHr(role: BinderAccessRole | null | undefined): boolean {
  return role === "admin" || role === "editor";
}

export function participatingEmployeeIds(project: LaborProject, employees: LaborEmployee[], month: string): string[] {
  if (!["참여중", "수행완료"].includes(project.status)) return [];
  if (!project.phases.some(phase => phase.start <= month && month <= phase.end)) return [];
  return employees.filter(employee => isActiveEmploymentMonth(employee, month)
    && project.allocations.some(allocation => allocation.employeeId === employee.id && participationRateForMonth(allocation, project, month) > 0))
    .map(employee => employee.id);
}

export function evidenceReadiness(input: {
  role: BinderAccessRole | null; project: LaborProject; employees: LaborEmployee[];
  month: string; notices: InsuranceNotice[]; selectedHashes: readonly string[];
}) {
  if (!canManageHr(input.role)) return { allowed: false, participants: [] as string[], issues: ["증빙 다운로드 권한이 없습니다."] };
  const participants = participatingEmployeeIds(input.project, input.employees, input.month);
  const issues: string[] = [];
  if (!participants.length) issues.push("해당 월의 참여인력이 없습니다.");
  for (const type of INSURANCE_TYPES) {
    const documents = input.notices.filter(notice => notice.type === type && notice.month === input.month);
    if (documents.length !== 1) { issues.push(`${insuranceLabels[type]}: 해당 월의 확정 고지내역이 필요합니다.`); continue; }
    const notice = documents[0];
    if (!originalAvailable(notice, input.selectedHashes)) issues.push(`${insuranceLabels[type]}: 저장한 내역과 같은 원본을 다시 선택해주세요. 서버에 업로드하지 않습니다.`);
    for (const employeeId of participants) {
      const employee=input.employees.find(e=>e.id===employeeId)!;
      if(isInsuranceExempt(employee,type)||isJoiningMonthUnbilled(input.notices,employee,input.month,type))continue;
      if (!notice.entries.some(entry => entry.employeeId === employeeId)) issues.push(`${employee.name||employeeId}: ${insuranceLabels[type]} 내역이 없습니다.`);
    }
  }
  return { allowed: !issues.length, participants, issues };
}

export type PdfEmployeeRow = { employeeId: string; page: number; top: number; bottom: number };
export type PdfPage = { width: number; height: number };
export type PageRedactionPlan = { page: number; remove: boolean; masks: { x: number; y: number; width: number; height: number }[] };

/** The extractor supplies every employee row, including each continuation fragment.
 * Unknown/ambiguous rows fail closed upstream; a name match alone is not enough.
 * Coordinates are top-left page coordinates and masks cover full horizontal rows.
 * This plan is NOT a secure PDF: the renderer must make a fresh image-only PDF.
 */
export function buildRedactionPlan(pages: PdfPage[], rows: PdfEmployeeRow[], participantIds: string[],allowExemptOnly=false): PageRedactionPlan[] {
  if ((!participantIds.length&&!allowExemptOnly) || !rows.length) throw new Error("참여인력 또는 직원 행을 확인하지 못했습니다.");
  const participants = new Set(participantIds);
  for (const id of participants) if (!rows.some(row => row.employeeId === id)) throw new Error(`참여인력 ${id}의 행이 없습니다.`);
  for (const row of rows) {
    const page = pages[row.page];
    if (!row.employeeId || !Number.isInteger(row.page) || !page
      || !Number.isFinite(row.top) || !Number.isFinite(row.bottom) || row.top < 0 || row.bottom > page.height || row.top >= row.bottom)
      throw new Error("직원 행 경계를 확인하지 못했습니다. 출력할 수 없습니다.");
  }
  return pages.map((page, index) => {
    if (!Number.isFinite(page.width) || !Number.isFinite(page.height) || page.width <= 0 || page.height <= 0)
      throw new Error("PDF 페이지 크기가 올바르지 않습니다.");
    const pageRows = rows.filter(row => row.page === index).sort((a, b) => a.top - b.top);
    for (let i = 1; i < pageRows.length; i++) {
      if (pageRows[i].top < pageRows[i - 1].bottom && pageRows[i].employeeId !== pageRows[i - 1].employeeId)
        throw new Error("직원 행이 서로 겹칩니다. 확인 후 출력해주세요.");
    }
    return { page: index, remove: !(allowExemptOnly&&!participants.size&&index===0)&&!pageRows.some(row => participants.has(row.employeeId)),
      masks: pageRows.filter(row => !participants.has(row.employeeId))
        .map(row => ({ x: 0, y: row.top, width: page.width, height: row.bottom - row.top })) };
  });
}
