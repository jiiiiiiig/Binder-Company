import type { DataPatch } from "../collaboration";
import { applyPatches } from "../collaboration";
import {
  isActiveEmploymentMonth,
  migrateEmploymentDepartureMonths,
} from "../employment";
import { assertWorkspaceShape } from "../empty-workspace";
import { categoryForStandard } from "../expense-model";
import type { AppNotification } from "../notifications/model";
import {
  migrateParticipationRanges,
  participationRateForMonth,
} from "../participation";
import { legacyUpdateNotifications } from "../updates/legacy-notes";
import { ceil2, displayValue, percent, raw10, tk, won } from "./format";
import type { Data, Employee, HistoryEntry, Project, Tab } from "./model";

export const active = isActiveEmploymentMonth,
  inRange = (k: string, s: string, e: string) => k >= s && k <= e,
  monthsBetween = (s: string, e: string) => {
    const [sy, sm] = s.split("-").map(Number),
      [ey, em] = e.split("-").map(Number);
    return Math.max(0, (ey - sy) * 12 + em - sm + 1);
  };

export const sortEmployees = (items: Employee[]) =>
  [...items].sort((a, b) =>
    a.id.localeCompare(b.id, "ko-KR", { numeric: true, sensitivity: "base" }),
  );

export const applyDataMigrations = (data: Data) =>
  migrateParticipationRanges(migrateEmploymentDepartureMonths(data).data).data;

export function normalize(v: any): Data {
  assertWorkspaceShape(v);
  return applyDataMigrations({
    ...v,
    employees: sortEmployees(v.employees),
    projects: v.projects.map((stored: any, i: number) => {
      // Identify the old format on each project. An empty alias must never reset another project.
      const p =
        !Object.hasOwn(stored, "alias") && Array.isArray(stored.categories)
          ? {
              ...stored,
              alias: stored.name?.slice(0, 6) || `과제${i + 1}`,
              status: stored.status ?? "참여중",
              role: stored.role ?? "주관",
              threeFive: stored.threeFive ?? false,
              lead: stored.lead ?? "",
              ourLead: stored.ourLead ?? "",
              program: stored.program ?? "",
              agencyMemo: stored.agencyMemo ?? "",
              submission: stored.submission ?? "",
              payment: stored.payment ?? "",
              accounting: stored.accounting ?? "",
              accountingMemo: stored.accountingMemo ?? "",
              governmentTotal: stored.governmentTotal ?? 0,
              ourGovernment: stored.ourGovernment ?? 0,
              participants: stored.participants ?? "",
              sales: stored.sales ?? 0,
              employment: stored.employment ?? 0,
              phases: stored.phases.map((x: any, index: number) => ({
                ...x,
                id: x.id || `${stored.id}-phase-${index + 1}`,
                cashBudget: (x.cashBudget ?? 0) * 1000,
                inkindBudget: (x.inkindBudget ?? 0) * 1000,
                laborChecks: x.laborChecks ?? {},
              })),
              allocations: (stored.allocations ?? []).map((a: any) => ({
                ...a,
                kind: a.kind ?? "미참여",
                prohibited: a.prohibited ?? false,
              })),
              lines: (stored.lines ?? []).map((l: any) => ({
                ...l,
                cash: l.cash ?? (l.actual ?? l.planned ?? 0) * 1000,
                inkind: l.inkind ?? 0,
                carryoverCash: l.carryoverCash ?? 0,
                memo: l.memo ?? "",
              })),
            }
          : stored;
      const phases = (p.phases || []).map((x: any, index: number) => ({
        ...x,
        id: x.id || `${p.id}-phase-${index + 1}`,
        laborCashBudget: x.laborCashBudget ?? x.cashBudget,
        laborInkindBudget: x.laborInkindBudget ?? x.inkindBudget,
        laborCarryoverCashBudget: x.laborCarryoverCashBudget ?? 0,
        laborChecks: x.laborChecks || {},
      }));
      const firstPhaseId = phases[0]?.id;
      const fundingStandard = p.fundingStandard || "innovation";
      return {
        ...p,
        status: p.status === "완료" ? "수행완료" : p.status,
        fundingStandard,
        phases,
        lines: (p.lines || []).map((line: any) => ({
          ...line,
          phaseId: line.phaseId || firstPhaseId,
          category: categoryForStandard(line.category, fundingStandard),
          carryoverCash: line.carryoverCash ?? 0,
        })),
      };
    }),
  });
}

export const plainEmployee = (e: Employee) => ({ ...e });

export const plainProject = (p: Project) => ({ ...p });

export function describeChange(
  before: Data,
  after: Data,
): Omit<HistoryEntry, "id" | "createdAt" | "updatedAt"> | null {
  if (before.employees.length !== after.employees.length) {
    const added = after.employees.find(
      (e) => !before.employees.some((x) => x.id === e.id),
    );
    const removed = before.employees.find(
      (e) => !after.employees.some((x) => x.id === e.id),
    );
    return {
      category: "직원",
      title: added
        ? `${added.name} 직원 추가`
        : `${removed?.name || "직원"} 삭제`,
      detail: added
        ? `직원 ${added.name}을(를) 추가했습니다.`
        : "직원 정보를 삭제했습니다.",
      target: `employee-list`,
    };
  }
  for (const oldEmployee of before.employees) {
    const employee =
      after.employees.find((e) => e.id === oldEmployee.id) ||
      after.employees.find((e) => e.name === oldEmployee.name);
    if (
      !employee ||
      JSON.stringify(plainEmployee(oldEmployee)) ===
        JSON.stringify(plainEmployee(employee))
    )
      continue;
    const salaryMonths = Object.keys({
      ...oldEmployee.salaries,
      ...employee.salaries,
    }).filter((k) => oldEmployee.salaries[k] !== employee.salaries[k]);
    if (salaryMonths.length) {
      const month = salaryMonths[0];
      return {
        category: "급여",
        title: `${employee.name} 기본급 변경`,
        detail: `${month}: ${tk(oldEmployee.salaries[month] || 0)}천원 → ${tk(employee.salaries[month] || 0)}천원${salaryMonths.length > 1 ? ` (이후 ${salaryMonths.length - 1}개월 자동 반영)` : ""}`,
        target: `salary:${employee.id}`,
      };
    }
    return {
      category: "직원",
      title: `${employee.name} 직원정보 변경`,
      detail: "이름, 사번, 재직기간, 메모 또는 표시 상태를 변경했습니다.",
      target: `employee:${employee.id}`,
    };
  }
  if (before.projects.length !== after.projects.length) {
    const added = after.projects.find(
      (p) => !before.projects.some((x) => x.id === p.id),
    );
    const removed = before.projects.find(
      (p) => !after.projects.some((x) => x.id === p.id),
    );
    return {
      category: "과제정보",
      title: added
        ? `${added.alias} 과제 추가`
        : `${removed?.alias || "과제"} 삭제`,
      detail: added
        ? `과제 ${added.alias}을(를) 추가했습니다.`
        : "과제를 삭제했습니다.",
      target: "project-list",
    };
  }
  for (const oldProject of before.projects) {
    const project = after.projects.find((p) => p.id === oldProject.id);
    if (
      !project ||
      JSON.stringify(plainProject(oldProject)) ===
        JSON.stringify(plainProject(project))
    )
      continue;
    if (
      JSON.stringify(oldProject.allocations) !==
      JSON.stringify(project.allocations)
    ) {
      const oldAllocation =
          oldProject.allocations.find(
            (a) =>
              JSON.stringify(a) !==
              JSON.stringify(
                project.allocations.find((x) => x.employeeId === a.employeeId),
              ),
          ) || oldProject.allocations[0],
        allocation =
          project.allocations.find(
            (a) => a.employeeId === oldAllocation?.employeeId,
          ) ||
          project.allocations.find(
            (a) =>
              !oldProject.allocations.some(
                (x) => x.employeeId === a.employeeId,
              ),
          );
      const employee = after.employees.find(
          (e) => e.id === (allocation?.employeeId || oldAllocation?.employeeId),
        ),
        month = Object.keys({
          ...oldAllocation?.rates,
          ...allocation?.rates,
        }).find(
          (k) =>
            (oldAllocation?.rates?.[k] || 0) !== (allocation?.rates?.[k] || 0),
        );
      const detail = month
        ? `${employee?.name || allocation?.employeeId} · ${month}: ${raw10(oldAllocation?.rates?.[month] || 0)}% → ${raw10(allocation?.rates?.[month] || 0)}%`
        : oldAllocation?.kind !== allocation?.kind
          ? `${employee?.name || allocation?.employeeId}: ${oldAllocation?.kind || "없음"} → ${allocation?.kind || "없음"}`
          : `${employee?.name || allocation?.employeeId}의 참여기간 또는 청년신규 설정을 변경했습니다.`;
      return {
        category: "참여율",
        title: `${project.alias} 참여정보 변경`,
        detail,
        target: `allocation:${project.id}:${allocation?.employeeId || oldAllocation?.employeeId}`,
      };
    }
    if (JSON.stringify(oldProject.lines) !== JSON.stringify(project.lines)) {
      const oldLine = oldProject.lines.find(
          (l) =>
            JSON.stringify(l) !==
            JSON.stringify(project.lines.find((x) => x.id === l.id)),
        ),
        line =
          project.lines.find((l) => l.id === oldLine?.id) ||
          project.lines.find(
            (l) => !oldProject.lines.some((x) => x.id === l.id),
          );
      let detail =
        line && !oldLine
          ? `‘${line.title || "새 내역"}’ 추가`
          : oldLine && !line
            ? `‘${oldLine.title || "사업비 내역"}’ 삭제`
            : `‘${line?.title || oldLine?.title || "사업비 내역"}’ 내용을 변경했습니다.`;
      if (oldLine && line) {
        if (oldLine.cash !== line.cash)
          detail = `‘${line.title}’ 현금: ${won(oldLine.cash)} → ${won(line.cash)}`;
        else if (oldLine.inkind !== line.inkind)
          detail = `‘${line.title}’ 현물: ${won(oldLine.inkind)} → ${won(line.inkind)}`;
        else if ((oldLine.carryoverCash || 0) !== (line.carryoverCash || 0))
          detail = `‘${line.title}’ 계속비(현금): ${won(oldLine.carryoverCash || 0)} → ${won(line.carryoverCash || 0)}`;
        else if (oldLine.executed !== line.executed)
          detail = `‘${line.title}’ 집행: ${oldLine.executed ? "완료" : "미완료"} → ${line.executed ? "완료" : "미완료"}`;
        else if (oldLine.evidence !== line.evidence)
          detail = `‘${line.title}’ 증빙: ${oldLine.evidence ? "구비" : "미구비"} → ${line.evidence ? "구비" : "미구비"}`;
      }
      return {
        category: "사업비",
        title: `${project.alias} 사업비 변경`,
        detail,
        target: `expense:${project.id}:${line?.id || oldLine?.id}`,
      };
    }
    if (JSON.stringify(oldProject.phases) !== JSON.stringify(project.phases)) {
      const index = oldProject.phases.findIndex(
          (p, i) => JSON.stringify(p) !== JSON.stringify(project.phases[i]),
        ),
        oldPhase = oldProject.phases[index],
        nextPhase = project.phases[index];
      const checkMonth =
        oldPhase && nextPhase
          ? Object.keys({
              ...oldPhase.laborChecks,
              ...nextPhase.laborChecks,
            }).find(
              (month) =>
                oldPhase.laborChecks?.[month]?.cash !==
                  nextPhase.laborChecks?.[month]?.cash ||
                oldPhase.laborChecks?.[month]?.inkind !==
                  nextPhase.laborChecks?.[month]?.inkind,
            )
          : undefined;
      if (checkMonth && oldPhase && nextPhase) {
        const kind =
            oldPhase.laborChecks?.[checkMonth]?.cash !==
            nextPhase.laborChecks?.[checkMonth]?.cash
              ? "현금"
              : "현물",
          checked =
            kind === "현금"
              ? !!nextPhase.laborChecks?.[checkMonth]?.cash
              : !!nextPhase.laborChecks?.[checkMonth]?.inkind,
          action = checked ? "집행완료 체크" : "집행완료 해제";
        return {
          category: "인건비",
          title: `${project.alias} ${Number(checkMonth.slice(5))}월 ${kind} ${action}`,
          detail: `${nextPhase.label} · ${checkMonth} ${kind} 인건비를 ${checked ? "집행 완료로 표시했습니다." : "미완료로 변경했습니다."}`,
          target: `labor-check:${project.id}:${checkMonth}:${kind}`,
        };
      }
      let detail = `${nextPhase?.label || oldPhase?.label || "연차"} 정보를 변경했습니다.`;
      if (oldPhase && nextPhase) {
        if (oldPhase.cashBudget !== nextPhase.cashBudget)
          detail = `${nextPhase.label} 연차 현금 총액: ${won(oldPhase.cashBudget || 0)} → ${won(nextPhase.cashBudget || 0)}`;
        else if (oldPhase.inkindBudget !== nextPhase.inkindBudget)
          detail = `${nextPhase.label} 연차 현물 총액: ${won(oldPhase.inkindBudget || 0)} → ${won(nextPhase.inkindBudget || 0)}`;
        else if (oldPhase.laborCashBudget !== nextPhase.laborCashBudget)
          detail = `${nextPhase.label} 인건비 현금 예산: ${won(oldPhase.laborCashBudget || 0)} → ${won(nextPhase.laborCashBudget || 0)}`;
        else if (oldPhase.laborInkindBudget !== nextPhase.laborInkindBudget)
          detail = `${nextPhase.label} 인건비 현물 예산: ${won(oldPhase.laborInkindBudget || 0)} → ${won(nextPhase.laborInkindBudget || 0)}`;
        else if (
          oldPhase.laborCarryoverCashBudget !==
          nextPhase.laborCarryoverCashBudget
        )
          detail = `${nextPhase.label} 인건비 계속비(현금): ${won(oldPhase.laborCarryoverCashBudget || 0)} → ${won(nextPhase.laborCarryoverCashBudget || 0)}`;
        else if (oldPhase.start !== nextPhase.start)
          detail = `${nextPhase.label} 시작월: ${oldPhase.start || "없음"} → ${nextPhase.start || "없음"}`;
        else if (oldPhase.end !== nextPhase.end)
          detail = `${nextPhase.label} 종료월: ${oldPhase.end || "없음"} → ${nextPhase.end || "없음"}`;
        else if (oldPhase.stage !== nextPhase.stage)
          detail = `${nextPhase.label} 단계: ${oldPhase.stage || "없음"} → ${nextPhase.stage || "없음"}`;
        else if (oldPhase.label !== nextPhase.label)
          detail = `연차명: ${oldPhase.label || "없음"} → ${nextPhase.label || "없음"}`;
      }
      return {
        category: "인건비",
        title: `${project.alias} 연차·예산 변경`,
        detail,
        target: `phase:${project.id}:${index}`,
      };
    }
    const fields: [keyof Project, string][] = [
      ["status", "상태"],
      ["alias", "별명"],
      ["laborMethod", "인건비 계산방식"],
      ["youthRequired", "청년의무 필요 인원"],
      ["youthSlots", "청년의무 자리 배정"],
      ["multiplier", "인건비 1.1배 적용"],
      ["name", "과제명"],
      ["number", "과제번호"],
      ["program", "사업명"],
      ["ministry", "소관부처"],
      ["agency", "전문기관"],
      ["accounting", "회계법인"],
      ["start", "시작"],
      ["end", "종료"],
    ];
    const changed = fields.find(([key]) => oldProject[key] !== project[key]);
    return {
      category: "과제정보",
      title: `${project.alias} 과제정보 변경`,
      detail: changed
        ? `${changed[1]}: ${String(oldProject[changed[0]] || "없음")} → ${String(project[changed[0]] || "없음")}`
        : "과제 기본정보를 변경했습니다.",
      target: `project:${project.id}`,
    };
  }
  return null;
}

export function notificationConditions(data: Data): AppNotification[] {
  const now = new Date(),
    createdAt = now.toISOString(),
    found: AppNotification[] = legacyUpdateNotifications();
  data.projects
    .filter((p) => p.status !== "탈락")
    .forEach((project) => {
      project.lines
        .filter((line) => line.executed && !line.evidence)
        .forEach((line) =>
          found.push({
            id: `evidence:${project.id}:${line.id}`,
            createdAt,
            level: "주의",
            projectId: project.id,
            title: `${project.alias} 증빙 미구비`,
            detail: `집행 완료한 ‘${line.title || "사업비 내역"}’의 증빙이 아직 구비되지 않았습니다.`,
          }),
        );
      const end = new Date(`${project.end}-01T00:00:00+09:00`);
      end.setMonth(end.getMonth() + 1);
      end.setDate(0);
      const days = Math.ceil((end.getTime() - now.getTime()) / 86400000);
      if (days >= 0 && days <= 60)
        found.push({
          id: `deadline:${project.id}:${project.end}`,
          createdAt,
          level: "일정",
          projectId: project.id,
          title: `${project.alias} 종료 ${days}일 전`,
          detail: `과제 종료일 ${project.end}이(가) 가까워졌습니다. 잔액과 증빙을 확인하세요.`,
        });
    });
  const months = new Set<string>();
  data.projects.forEach((p) =>
    p.allocations.forEach((a) =>
      Object.keys(a.rates || {}).forEach((k) => months.add(k)),
    ),
  );
  data.employees.forEach((employee) =>
    months.forEach((k) => {
      const total = data.projects
        .filter((p) => p.status !== "탈락")
        .reduce((sum, p) => {
          const allocation = p.allocations.find(
            (item) => item.employeeId === employee.id,
          );
          return (
            sum +
            (allocation
              ? ceil2(participationRateForMonth(allocation, p, k))
              : 0)
          );
        }, 0);
      if (total > 100)
        found.push({
          id: `over-rate:${employee.id}:${k}`,
          createdAt,
          level: "주의",
          title: `${employee.name} 참여율 100% 초과`,
          detail: `${k} 합산 참여율이 ${percent(total)}입니다. 참여율을 조정하세요.`,
        });
    }),
  );
  return found;
}

export function syncNotifications(data: Data): Data {
  const existing = data.notifications || [],
    map = new Map(existing.map((n) => [n.id, n]));
  for (const item of notificationConditions(data))
    if (!map.has(item.id)) map.set(item.id, item);
  return {
    ...data,
    notifications: [...map.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 300),
  };
}

export const withoutHistory = (data: Data) => {
  const { history: _, ...editable } = data;
  return editable;
};

export function patchDescription(base: Data, patch: DataPatch) {
  const [root, item] = patch.path;
  const target = root?.type === "property" ? root.key : "";
  const scoped = {
    ...base,
    history: [],
    notifications: [],
    projects:
      target === "projects" && item?.type === "key"
        ? base.projects.filter((project) => project.id === item.value)
        : [],
    employees:
      target === "employees" && item?.type === "key"
        ? base.employees.filter((employee) => employee.id === item.value)
        : base.employees,
  };
  const after = applyPatches(scoped, [patch]);
  const described = describeChange(scoped, after);
  return described
    ? `${described.title} · ${described.detail}`
    : `${patch.path.map((token) => (token.type === "property" ? token.key : token.type === "index" ? String(token.index + 1) : token.value)).join(" · ")}: ${displayValue(patch.before)} → ${displayValue(patch.after)}`;
}

export const pageLabels: Record<Tab, string> = {
  salary: "급여표",
  rates: "참여율",
  labor: "과제별 인건비",
  expenses: "과제별 사업비",
  projects: "과제정보",
  access: "권한 관리",
  insurance: "보험 금액·PDF",
  payroll: "급여대장",
};

export const pageCategories: Record<Tab, HistoryEntry["category"]> = {
  salary: "급여",
  rates: "참여율",
  labor: "인건비",
  expenses: "사업비",
  projects: "과제정보",
  access: "과제정보",
  insurance: "급여",
  payroll: "급여",
};
