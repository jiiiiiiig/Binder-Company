export type FundingStandard = "innovation" | "environment" | "startup";

export type ExpenseCategory = {
  key: string;
  name: string;
  direct: boolean;
  inkind: boolean;
};

export const fundingStandardLabels: Record<FundingStandard, string> = {
  innovation: "혁신법",
  environment: "환경부",
  startup: "창진원",
};

export const fundingStandardCategories: Record<FundingStandard, ExpenseCategory[]> = {
  innovation: [
    { key: "labor", name: "인건비", direct: true, inkind: true },
    { key: "equipment", name: "연구시설장비비", direct: true, inkind: true },
    { key: "materials", name: "연구재료비", direct: true, inkind: false },
    { key: "activities", name: "연구활동비", direct: true, inkind: false },
    { key: "allowance", name: "연구수당", direct: true, inkind: false },
    { key: "indirect", name: "간접비", direct: false, inkind: false },
  ],
  environment: [
    { key: "labor", name: "인건비", direct: true, inkind: true },
    { key: "operating", name: "운영비", direct: true, inkind: false },
    { key: "travel", name: "여비", direct: true, inkind: false },
    { key: "promotion", name: "업무추진비", direct: true, inkind: false },
    { key: "intangible", name: "무형자산", direct: true, inkind: false },
  ],
  startup: [
    { key: "materials", name: "재료비", direct: true, inkind: false },
    { key: "outsourcing", name: "외주용역비", direct: true, inkind: false },
    { key: "machinery", name: "기계장치", direct: true, inkind: false },
    { key: "intangible", name: "무형자산", direct: true, inkind: false },
    { key: "labor", name: "인건비", direct: true, inkind: true },
    { key: "fees", name: "지급수수료", direct: true, inkind: false },
    { key: "travel", name: "여비", direct: true, inkind: false },
    { key: "training", name: "교육훈련비", direct: true, inkind: false },
    { key: "advertising", name: "광고선전비", direct: true, inkind: false },
  ],
};

export function categoriesFor(standard?: FundingStandard) {
  return fundingStandardCategories[standard || "innovation"];
}

const categoryMigrationTargets: Record<FundingStandard, Record<string, string>> = {
  innovation: {
    labor: "labor",
    equipment: "equipment",
    machinery: "equipment",
    intangible: "equipment",
    materials: "materials",
  },
  environment: {
    labor: "labor",
    travel: "travel",
    promotion: "promotion",
    advertising: "promotion",
    intangible: "intangible",
  },
  startup: {
    labor: "labor",
    equipment: "machinery",
    machinery: "machinery",
    materials: "materials",
    intangible: "intangible",
    travel: "travel",
    promotion: "advertising",
    advertising: "advertising",
  },
};

const fallbackCategory: Record<FundingStandard, string> = {
  innovation: "activities",
  environment: "operating",
  startup: "fees",
};

export function categoryForStandard(category: string, standard?: FundingStandard) {
  const target = standard || "innovation";
  if (categoriesFor(target).some((item) => item.key === category)) return category;
  return categoryMigrationTargets[target][category] || fallbackCategory[target];
}

export function hasDirectIndirectSplit(standard?: FundingStandard) {
  return (standard || "innovation") === "innovation";
}

export function lineBelongsToPhase(
  linePhaseId: string | undefined,
  activePhaseId: string,
  firstPhaseId: string,
) {
  return linePhaseId ? linePhaseId === activePhaseId : activePhaseId === firstPhaseId;
}

export function ceilToTwoDecimals(value: number) {
  const tenDecimalUnits = Math.round(value * 10_000_000_000);
  return Math.ceil(tenDecimalUnits / 100_000_000) / 100;
}

export function truncateToThousand(amount: number) {
  return Math.floor((amount + 0.000001) / 1000) * 1000;
}

export function laborAmountFromSalary(
  salaryInThousands: number,
  participationRate: number,
  multiplierApplied: boolean,
) {
  return truncateToThousand(
    salaryInThousands *
      1000 *
      (ceilToTwoDecimals(participationRate) / 100) *
      (multiplierApplied ? 1.1 : 1),
  );
}

export type PayrollCoverageEntry = {
  kind: "cash" | "inkind";
  participationRate: number;
};

/**
 * 급여표 하단의 충당 분석은 기본급을 기준으로 한다.
 * 1.1배 과제의 추가 10%는 퇴직급여충당금·기관부담금이므로
 * 다른 직원의 기본급 미충당액을 상쇄하면 안 된다.
 */
export function payrollCoverageFromSalary(
  salaryInThousands: number,
  entries: PayrollCoverageEntry[],
) {
  let cash = 0;
  let inkind = 0;
  for (const entry of entries) {
    const amount =
      laborAmountFromSalary(
        salaryInThousands,
        entry.participationRate,
        false,
      ) / 1000;
    if (entry.kind === "cash") cash += amount;
    else inkind += amount;
  }
  return {
    cash,
    inkind,
    uncovered: Math.max(0, salaryInThousands - cash - inkind),
  };
}

export function combinedExecution(executedLabor:number,executedExpenses:number,budget:number){
  const executed=executedLabor+executedExpenses;
  return {executed,rate:Number.isFinite(executed)&&Number.isFinite(budget)?(budget?executed/budget*100:0):NaN};
}
