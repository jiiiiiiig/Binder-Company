import type { NoticeAmounts } from './insurance.ts';
import { floorRatio, requireMonth } from './money.ts';

/** Monthly salary less the effective meal/childcare exclusions, in whole KRW.
 * This is an estimate basis, not a replacement for the insurer's reported remuneration. */
export type InsuranceForecastInput = { basisWon: number; basisByMonth?:Readonly<Record<string,number>> };

// Eligibility is stored with the employee in its own environment.
// accident total 7.50 per mille, including wage claim 0.90 per mille.
// Eligibility is stored with the employee in its own environment.
// where no new schedule is available; actual notices always take precedence.
export const insuranceForecastPolicy = {
  verifiedAt: '2026-10-29',
  companyRateFrom: '2026-01',
  healthLatestYear: 2026,
  pensionLatestLimitFrom: '2026-07',
} as const;

const tenWon = (numerator: bigint, denominator: bigint) => floorRatio(numerator, denominator * 10n) * 10;
const amountOrZero = (source: number, computed: number) => source === 0 ? 0 : computed;

/** Normal schedule for a not-yet-billed employee, never a saved notice. Nonzero
 * markers select the configured schedule without treating an omitted row as an
 * explicit zero eligibility flag from an actual bill. */
export function forecastUnbilledNoticeAmounts(type:'employment'|'accident',month:string,input:InsuranceForecastInput):NoticeAmounts|null {
  const schedule:NoticeAmounts=type==='employment'
    ?{type,employeeUnemployment:1,employerUnemployment:1,employerSupport:1}
    :{type,billedEmployerTotal:1,wageClaimIncluded:1};
  return forecastNoticeAmounts(schedule,month,input);
}

/** Only constructs an ephemeral NORMAL one-month estimate. Never divide a final bill,
 * infer a company rate from it, spread it over months, or mutate its stored source.
 * A previously explicit zero component remains zero until another actual notice changes
 * that component; this is a preservation rule, not an inference of age/eligibility. */
export function forecastNoticeAmounts(source: NoticeAmounts, month: string, input: InsuranceForecastInput): NoticeAmounts | null {
  requireMonth(month);
  const year = Number(month.slice(0, 4));
  if (!input || !Number.isSafeInteger(input.basisWon) || input.basisWon < 0 || year < 2024) return null;
  const basis = BigInt(input.basisWon);
  switch (source.type) {
    case 'health': {
      const healthRate = year < 2026 ? 709n : 719n;
      const totalMinimum = year < 2026 ? 19780n : 20160n;
      const totalMaximum = year === 2024 ? 8481420n : year === 2025 ? 9008340n : 9183480n;
      const totalScaled = basis * healthRate;
      const bounded = totalScaled < totalMinimum * 10000n ? totalMinimum * 10000n
        : totalScaled > totalMaximum * 10000n ? totalMaximum * 10000n : totalScaled;
      const normalHealth = tenWon(bounded, 20000n);
      // Apply the care ratio to rounded personal health BEFORE independently preserving
      // the source's zero flags. A zero health component must not erase nonzero care.
      const normalCare = tenWon(BigInt(normalHealth) * (year < 2026 ? 9182n : 9448n), year < 2026 ? 70900n : 71900n);
      return { type: 'health', healthBilledTotal: amountOrZero(source.healthBilledTotal, normalHealth),
        careBilledTotal: amountOrZero(source.careBilledTotal, normalCare) };
    }
    case 'pension': {
      const [minimum, maximum] = month >= '2026-07' ? [410000n, 6590000n]
        : month >= '2025-07' ? [400000n, 6370000n]
        : month >= '2024-07' ? [390000n, 6170000n] : [370000n, 5900000n];
      const roundedBasis = basis / 1000n * 1000n;
      const bounded = roundedBasis < minimum ? minimum : roundedBasis > maximum ? maximum : roundedBasis;
      const personalRate = year < 2026 ? 450n : BigInt(475 + 25 * (Math.min(year, 2033) - 2026));
      const normal = tenWon(bounded * personalRate, 10000n);
      return { type: 'pension', employee: amountOrZero(source.employee, normal), employer: amountOrZero(source.employer, normal) };
    }
    case 'employment': {
      const unemployment = tenWon(basis * 9n, 1000n), support = tenWon(basis * 25n, 10000n);
      return { type: 'employment', employeeUnemployment: amountOrZero(source.employeeUnemployment, unemployment),
        employerUnemployment: amountOrZero(source.employerUnemployment, unemployment), employerSupport: amountOrZero(source.employerSupport, support) };
    }
    case 'accident': {
      // A zero final total can contain offsetting settlement components in the actual
      // notice. Preserve that actual breakdown there, but do not manufacture a negative
      // accident component plus a positive wage-claim forecast that merely net to zero.
      if (source.billedEmployerTotal === 0)
        return { type: 'accident', billedEmployerTotal: 0, wageClaimIncluded: 0 };
      // There is no confirmed company accident rate before 2026. Explicit zero stays
      // zero without inventing a historic rate; a nonzero historical estimate fails closed.
      if (month < insuranceForecastPolicy.companyRateFrom)
        return null;
      const total = tenWon(basis * 75n, 10000n), wageClaim = tenWon(basis * 9n, 10000n);
      return { type: 'accident', billedEmployerTotal: amountOrZero(source.billedEmployerTotal, total),
        wageClaimIncluded: amountOrZero(source.wageClaimIncluded, wageClaim) };
    }
  }
}
