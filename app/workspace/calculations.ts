import type { LaborMonthResult } from "../hr/labor-engine";
import { calculateLaborMonth, summarizePayrollMonth } from "../hr/labor-engine";
import {
  allocationKindForMonth,
  participationRateForMonth,
} from "../participation";
import { sortProjects } from "../project-order";
import { monthsInRange } from "../timeline";
import type { LiveWorkspaceContext } from "./context";
import { active } from "./data";
import { ceil2 } from "./format";
import type { Employee, Project } from "./model";
export function createWorkspaceCalculations(
  context: Pick<
    LiveWorkspaceContext,
    | "data"
    | "hr"
    | "includeApplying"
    | "keys"
    | "ph"
    | "project"
    | "remoteLabor"
    | "tab"
    | "viewer"
  >,
) {
  const {
    data,
    hr,
    includeApplying,
    keys,
    ph,
    project,
    remoteLabor,
    tab,
    viewer,
  } = context;
  const applicable = data.projects.filter(
    (p) =>
      p.status !== "탈락" &&
      (p.status !== "지원중" ||
        (Array.isArray(includeApplying)
          ? includeApplying.includes(p.id)
          : includeApplying)),
  );
  const rateSum = (e: Employee, k: string) =>
    applicable.reduce((s, p) => {
      const a = p.allocations.find((a) => a.employeeId === e.id);
      return s + (a ? ceil2(participationRateForMonth(a, p, k)) : 0);
    }, 0);
  const rateBreakdown = (e: Employee, k: string) =>
    sortProjects(applicable).flatMap((p) => {
      const allocation = p.allocations.find((item) => item.employeeId === e.id);
      if (!allocation) return [];
      const rate = ceil2(participationRateForMonth(allocation, p, k));
      if (rate <= 0) return [];
      return [
        {
          project: p.alias,
          kind: allocationKindForMonth(allocation, p, k),
          rate,
        },
      ];
    });
  const laborForProject = (
    p: Project,
    e: Employee,
    k: string,
  ): LaborMonthResult => {
    if (p.laborMethod === "actual-insurance" && viewer?.role === "viewer") {
      const outcome = remoteLabor[p.id]?.[e.id]?.[k];
      return {
        salary: 0,
        employerInsurance: null,
        retirement: null,
        ...(outcome || {
          amount: null,
          executableAmount: null,
          forecast: true,
          kind: "미참여" as const,
          rate: 0,
          issues: ["최신 계산 결과 확인 중"],
        }),
      };
    }
    return calculateLaborMonth({
      project: p,
      employee: e,
      month: k,
      asOfDate: new Date().toLocaleDateString("en-CA", {
        timeZone: "Asia/Seoul",
      }),
      notices: hr.notices,
      employment: hr.profiles.find((profile) => profile.employeeId === e.id),
    });
  };
  const laborResult = (e: Employee, k: string) =>
    laborForProject(project, e, k);
  const laborByEmployee = Object.fromEntries(
    data.employees.map((e) => [
      e.id,
      Object.fromEntries(
        monthsInRange(ph.start, ph.end).map((k) => [k, laborResult(e, k)]),
      ),
    ]),
  );
  const laborPhase = monthsInRange(ph.start, ph.end).map((k) => ({
    k,
    ...project.allocations.reduce(
      (o, a) => {
        const e = data.employees.find((e) => e.id === a.employeeId);
        const kind = allocationKindForMonth(a, project, k);
        if (e && kind !== "미참여" && !a.excluded?.[k] && active(e, k)) {
          const result = laborByEmployee[e.id][k];
          o[kind === "현금" ? "cash" : "inkind"] += result.amount ?? NaN;
          o[kind === "현금" ? "executedCash" : "executedInkind"] +=
            result.executableAmount ?? NaN;
        }
        return o;
      },
      { cash: 0, inkind: 0, executedCash: 0, executedInkind: 0 },
    ),
  }));
  const laborTotals = {
    cash: laborPhase.reduce((s, x) => s + x.cash, 0),
    inkind: laborPhase.reduce((s, x) => s + x.inkind, 0),
  };
  const laborExecutedTotal = laborPhase.reduce(
      (s, x) =>
        s +
        (ph.laborChecks[x.k]?.cash ? x.executedCash : 0) +
        (ph.laborChecks[x.k]?.inkind ? x.executedInkind : 0),
      0,
    ),
    laborBudgetTotal =
      (ph.laborCashBudget ?? ph.cashBudget) +
      (ph.laborInkindBudget ?? ph.inkindBudget);
  const analysis =
    tab === "salary"
      ? keys.map((month) =>
          summarizePayrollMonth({
            employees: data.employees,
            projects: data.projects,
            month,
            laborFor: laborForProject,
          }),
        )
      : [];
  return {
    applicable,
    rateSum,
    rateBreakdown,
    laborForProject,
    laborResult,
    laborByEmployee,
    laborPhase,
    laborTotals,
    laborExecutedTotal,
    laborBudgetTotal,
    analysis,
  };
}
