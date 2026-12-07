/** All HR amounts are integer KRW. Legacy salary storage remains in thousands. */
export function requireWon(value: number, label = "금액"): number {
  if (!Number.isSafeInteger(value)) throw new Error(`${label}: 원 단위 정수가 필요합니다.`);
  return value;
}

function decimalFraction(value: number): [bigint, bigint] {
  if (!Number.isFinite(value)) throw new Error("유효하지 않은 숫자입니다.");
  const [mantissa, exponentText = "0"] = value.toString().toLowerCase().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const exponent = Number(exponentText) - fraction.length;
  const numerator = BigInt(`${whole}${fraction}`);
  return exponent >= 0
    ? [numerator * 10n ** BigInt(exponent), 1n]
    : [numerator, 10n ** BigInt(-exponent)];
}

export function floorRatio(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) throw new Error("분모는 양수여야 합니다.");
  const quotient = numerator / denominator;
  const result = numerator < 0n && numerator % denominator !== 0n ? quotient - 1n : quotient;
  const amount = Number(result);
  return requireWon(amount);
}

/** No ceil-to-two-decimals: the entered rate is used exactly. */
export function applyRateWon(amount: number, rate: number, divisor = 100): number {
  requireWon(amount);
  if (rate < 0 || rate > 100 || !Number.isSafeInteger(divisor) || divisor <= 0)
    throw new Error("참여율은 0~100%여야 합니다.");
  const [numerator, denominator] = decimalFraction(rate);
  return floorRatio(BigInt(amount) * numerator, denominator * BigInt(divisor));
}

export function sumWon(values: number[]): number {
  return requireWon(values.reduce((sum, amount) => sum + requireWon(amount), 0));
}

export function requireMonth(month: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("연월 형식을 확인해주세요.");
  return month;
}

export function latestEffective<T>(records: Record<string, T>, month: string): { month: string; value: T } | null {
  requireMonth(month);
  const key = Object.keys(records).filter(key => requireMonth(key) <= month).sort().at(-1);
  return key === undefined ? null : { month: key, value: records[key] };
}
