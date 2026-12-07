import type { AllocationChange } from "../allocation-edit";
import {
  editProjectAllocation,
  participationRateChange,
} from "../allocation-edit";
import { allocateEmployeeNumber } from "../employee-number";
import { allocationKindForPhase } from "../participation";
import { monthsInRange } from "../timeline";
import { emptyRates } from "./calendar";
import type { LiveWorkspaceContext } from "./context";
import { active } from "./data";
import type { Employee, Kind, MonthlyKind, Phase, Project } from "./model";
export function createWorkspaceEdits(
  context: Pick<
    LiveWorkspaceContext,
    | "dbLoaded"
    | "employeeNumberReservation"
    | "hr"
    | "inHistory"
    | "keys"
    | "ph"
    | "phaseIndex"
    | "project"
    | "saveInFlight"
    | "selectedPhaseId"
    | "setData"
    | "setPopup"
    | "setSaved"
    | "viewer"
    | "workspaceData"
    | "year"
  >,
) {
  const {
    dbLoaded,
    employeeNumberReservation,
    hr,
    inHistory,
    keys,
    ph,
    phaseIndex,
    project,
    saveInFlight,
    selectedPhaseId,
    setData,
    setPopup,
    setSaved,
    viewer,
    workspaceData,
    year,
  } = context;
  const patchProject = (patch: Partial<Project>) =>
      setData((d) => ({
        ...d,
        projects: d.projects.map((p) =>
          p.id === project.id ? { ...p, ...patch } : p,
        ),
      })),
    patchPhase = (patch: Partial<Phase>) =>
      patchProject({
        phases: project.phases.map((p, i) =>
          i === phaseIndex ? { ...p, ...patch } : p,
        ),
      });
  const setEmployee = (id: string, patch: Partial<Employee>) =>
    setData((d) => {
      const nid = patch.id || id,
        employees = d.employees
          .map((e) => (e.id === id ? { ...e, ...patch } : e))
          .sort((a, b) =>
            a.id.localeCompare(b.id, "ko-KR", {
              numeric: true,
              sensitivity: "base",
            }),
          );
      return {
        ...d,
        employees,
        projects:
          nid === id
            ? d.projects
            : d.projects.map((p) => ({
                ...p,
                allocations: p.allocations.map((a) =>
                  a.employeeId === id ? { ...a, employeeId: nid } : a,
                ),
              })),
      };
    });
  const salaryChange = (e: Employee, k: string, v: number) =>
    setData((d) => ({
      ...d,
      employees: d.employees.map((x) => {
        if (x.id !== e.id) return x;
        const seq = keys,
          st = seq.indexOf(k),
          prev = st > 0 ? x.salaries[seq[st - 1]] : undefined,
          salaries = { ...x.salaries, [k]: v },
          fixed =
            v === prev
              ? x.fixed.filter((z) => z !== k)
              : [...new Set([...x.fixed, k])];
        for (let i = st + 1; i < seq.length && !fixed.includes(seq[i]); i++)
          if (active(x, seq[i])) salaries[seq[i]] = v;
        return { ...x, salaries, fixed };
      }),
    }));
  const setAlloc = (eid: string, patch: AllocationChange) => {
      if (!viewer || viewer.role === "viewer" || inHistory || !dbLoaded) return;
      setData((current) => {
        if (!current.employees.some((employee) => employee.id === eid))
          return current;
        try {
          return {
            ...current,
            projects: current.projects.map((item) =>
              item.id === project.id
                ? editProjectAllocation(item, eid, patch)
                : item,
            ),
          };
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "참여정보를 반영하지 못했습니다. 작성 내용은 유지됩니다.";
          queueMicrotask(() => setSaved(message));
          return current;
        }
      });
    },
    setRate = (eid: string, k: string, v: number) =>
      setAlloc(eid, (allocation, current) =>
        participationRateChange(allocation, current, k, v),
      ),
    setAllocationMode = (eid: string, mode: Kind) => {
      setAlloc(eid, (allocation, current) => {
        const phaseKinds = {
          ...allocation.phaseKinds,
          [selectedPhaseId]: mode,
        };
        if (mode !== "MIX") return { phaseKinds };
        const previous = allocationKindForPhase(allocation, selectedPhaseId),
          fallback: MonthlyKind = previous === "현물" ? "현물" : "현금",
          monthKinds = { ...allocation.monthKinds };
        const editedPhase =
          current.phases?.find((item) => item.id === selectedPhaseId) ?? ph;
        monthsInRange(editedPhase.start, editedPhase.end).forEach((month) => {
          if (monthKinds[month] !== "현금" && monthKinds[month] !== "현물")
            monthKinds[month] = fallback;
        });
        return { phaseKinds, monthKinds };
      });
    },
    setMonthKind = (eid: string, month: string, kind: MonthlyKind) => {
      setAlloc(eid, (allocation) => ({
        monthKinds: { ...allocation.monthKinds, [month]: kind },
      }));
    };
  const addEmployee = () => {
    if (
      !viewer ||
      viewer.role === "viewer" ||
      inHistory ||
      !dbLoaded ||
      saveInFlight.current
    )
      return;
    try {
      const reserved = [
        ...hr.profiles.map((item) => item.employeeId),
        ...hr.notices.flatMap((notice) =>
          notice.entries.map((item) => item.employeeId),
        ),
      ];
      const { id, nextEmployeeNumber } = allocateEmployeeNumber(
        workspaceData.current,
        reserved,
        employeeNumberReservation.current,
      );
      employeeNumberReservation.current = nextEmployeeNumber;
      setData((d) => ({
        ...d,
        settings: {
          ...d.settings,
          nextEmployeeNumber: Math.max(
            d.settings?.nextEmployeeNumber ?? 1,
            nextEmployeeNumber,
          ),
        },
        employees: [
          ...d.employees,
          {
            id,
            name: "새 직원",
            memo: "",
            joined: `${year}-01`,
            left: null,
            salaries: Object.fromEntries(keys.map((k) => [k, 3000])),
            fixed: [`${year}-01`],
            insuranceExemptions: [],
          },
        ],
        projects: d.projects.map((p) => ({
          ...p,
          allocations: [
            ...p.allocations,
            {
              employeeId: id,
              kind: "미참여",
              youthNew: false,
              rates: emptyRates(),
            },
          ],
        })),
      }));
      setPopup({ type: "employee", id });
    } catch {
      setSaved("자동 사번을 확인하지 못했습니다 · 기존 직원 정보 유지");
    }
  };
  return {
    patchProject,
    patchPhase,
    setEmployee,
    salaryChange,
    setAlloc,
    setRate,
    setAllocationMode,
    setMonthKind,
    addEmployee,
  };
}
