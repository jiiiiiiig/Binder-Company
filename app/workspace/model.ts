import type { DataPatch } from "../collaboration";
import type { FundingStandard } from "../expense-model";
import type { YouthSlot } from "../hr/youth-obligation";
import type { AppNotification } from "../notifications/model";
import type { SavedPageChange } from "../workspace-restore";
import type { ItemRevision } from "../workspace-revisions";

export type Tab =
  | "salary"
  | "rates"
  | "labor"
  | "expenses"
  | "projects"
  | "access"
  | "insurance"
  | "payroll";

export type Status = "수행완료" | "참여중" | "지원중" | "탈락";

export type MonthlyKind = "현금" | "현물";

export type Kind = MonthlyKind | "미참여" | "MIX";

export type Employee = {
  id: string;
  name: string;
  insuranceExemptions?: readonly string[];
  department?: string;
  memo?: string;
  joined: string;
  left: string | null;
  salaries: Record<string, number>;
  fixed: string[];
  hidden?: boolean;
};

export type Allocation = {
  employeeId: string;
  kind: Kind;
  prohibited?: boolean;
  youthNew?: boolean;
  phaseKinds?: Record<string, Kind>;
  monthKinds?: Record<string, MonthlyKind>;
  rates: Record<string, number>;
  excluded?: Record<string, boolean>;
};

export type Phase = {
  id?: string;
  stage?: string;
  label: string;
  start: string;
  end: string;
  cashBudget: number;
  inkindBudget: number;
  laborCashBudget?: number;
  laborInkindBudget?: number;
  laborCarryoverCashBudget?: number;
  laborChecks: Record<
    string,
    {
      cash: boolean;
      inkind: boolean;
    }
  >;
};

export type Line = {
  id: string;
  phaseId?: string;
  category: string;
  title: string;
  cash: number;
  inkind: number;
  carryoverCash?: number;
  executed: boolean;
  evidence: boolean;
  memo: string;
};

export type HistoryEntry = {
  id: string;
  createdAt: string;
  updatedAt: string;
  category: "직원" | "급여" | "참여율" | "인건비" | "사업비" | "과제정보";
  title: string;
  detail: string;
  details?: string[];
  target: string;
  actorId?: string;
  actorName?: string;
  actorEmail?: string;
  revisions?: ItemRevision[];
  pageChanges?: SavedPageChange[];
  restoredFrom?: string;
};

export type Viewer = {
  userId: string;
  displayName: string;
  email: string;
  role: "admin" | "editor" | "viewer";
};

export type Project = {
  id: string;
  managementNo?: string;
  alias: string;
  name: string;
  status: Status;
  role: "주관" | "공동" | "위탁" | "주관(단독)";
  threeFive: boolean;
  lead: string;
  ourLead: string;
  number: string;
  program: string;
  ministry: string;
  agency: string;
  agencyMemo: string;
  submission: string;
  payment: string;
  accounting: string;
  accountingMemo: string;
  start: string;
  end: string;
  governmentTotal: number;
  ourGovernment: number;
  participants: string;
  sales: number;
  employment: number;
  multiplier: boolean;
  laborMethod?: "legacy" | "actual-insurance";
  includeRetirement?: boolean;
  youthRequired?: number;
  youthSlots?: YouthSlot[];
  fundingStandard?: FundingStandard;
  phases: Phase[];
  allocations: Allocation[];
  lines: Line[];
};

export type Data = {
  employees: Employee[];
  projects: Project[];
  history?: HistoryEntry[];
  notifications?: AppNotification[];
  settings?: {
    projectWidths?: number[];
    expenseWidths?: number[];
    employmentDepartureVersion?: number;
    participationRangeVersion?: number;
    emptyWorkspaceVersion?: number;
    nextEmployeeNumber?: number;
  };
};

export type ConflictDialog = {
  latest: Data;
  updatedAt: string;
  localPatches: DataPatch[];
  conflicts: DataPatch[];
  choices: Record<string, "latest" | "mine">;
  submitted: WorkspaceSaveSnapshot;
  discarded?: DataPatch[];
};

export type WorkspaceSaveSnapshot = {
  base: Data;
  draft: Data;
};

export type RateDetailPopup = {
  employeeName: string;
  month: string;
  items: {
    project: string;
    kind: Kind;
    rate: number;
  }[];
};

export type Popup =
  | {
      type: "employee";
      id: string;
    }
  | {
      type: "memo";
      projectId?: string;
      field: "agencyMemo" | "accountingMemo";
    }
  | {
      type: "line";
      projectId?: string;
      id: string;
    }
  | {
      type: "period";
      projectId: string;
    }
  | {
      type: "project";
      projectId: string;
      draft?: Project;
    }
  | {
      type: "hidden";
    }
  | null;
