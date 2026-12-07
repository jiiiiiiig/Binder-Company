import { monthsInRange } from "../timeline.ts";
import { isActiveEmploymentMonth } from "../employment.ts";
import { participationRateForMonth } from "../participation.ts";
import type { LaborEmployee, LaborProject } from "./labor-engine.ts";
import { requireMonth } from "./money.ts";

export type YouthAssignment = { employeeId: string; start: string; end: string };
export type YouthSlot = { id: string; assignments: YouthAssignment[] };
export type YouthProject = LaborProject & { youthRequired?: number; youthSlots?: YouthSlot[] };

/** Month-based management only. Partial-month statutory day counting is out of scope. */
export function youthProgress(project: YouthProject, employees: LaborEmployee[], allProjects: LaborProject[], asOfMonth: string) {
  requireMonth(asOfMonth);
  const byEmployee = new Map(employees.map(employee => [employee.id, employee]));
  const slots = project.youthSlots || [];
  const slotIds = new Set<string>();
  const duplicateIds = slots.some(slot => !slot.id || slotIds.has(slot.id) || !slotIds.add(slot.id));
  if (duplicateIds) throw new Error("청년의무 자리 식별자가 중복되었습니다.");
  const slotResults = slots.map(slot => {
    const recognized: string[] = [], expected: string[] = [], conflicts: string[] = [];
    for (const month of monthsInRange(project.start, project.end)) {
      const assignmentIds = slot.assignments.filter(row => row.start <= month && month <= row.end).map(row => row.employeeId);
      const eligible = [...new Set(assignmentIds)].filter(id => {
        const employee = byEmployee.get(id), allocation = project.allocations.find(row => row.employeeId === id);
        return employee && allocation?.youthNew && isActiveEmploymentMonth(employee, month)
          && participationRateForMonth(allocation, project, month) === 100;
      });
      if (!eligible.length) continue;
      if (eligible.length > 1) { conflicts.push(`${month}: 같은 자리에 인력이 겹칩니다.`); continue; }
      const employeeId = eligible[0];
      if (slots.some(other => other.id !== slot.id && other.assignments.some(row => row.employeeId === employeeId && row.start <= month && month <= row.end))) {
        conflicts.push(`${month}: 동일 인력이 여러 자리에 중복 배정되었습니다.`); continue;
      }
      if (allProjects.some(other => other.id !== project.id && ["참여중", "수행완료"].includes(other.status)
        && other.allocations.some(row => row.employeeId === employeeId && participationRateForMonth(row, other, month) > 0))) {
        conflicts.push(`${month}: 다른 과제 참여율과 중복됩니다.`); continue;
      }
      (month <= asOfMonth ? recognized : expected).push(month);
    }
    return { id: slot.id, recognized, expected, conflicts, fulfilled: recognized.length >= 12 };
  });
  const required = project.youthRequired || 0;
  const fulfilled = slotResults.filter(slot => slot.fulfilled).length;
  return { required, fulfilled, remaining: Math.max(0, required - fulfilled), slots: slotResults,
    complete: fulfilled >= required && slotResults.every(slot => !slot.conflicts.length) };
}
