export type DatedPeriod = { start: string; end: string };

export function monthIndex(value: string) {
  const [year, month] = value.split("-").map(Number);
  return Number.isFinite(year) && Number.isFinite(month) ? year * 12 + month : 0;
}

export function closestPeriodIndex(periods: DatedPeriod[], currentMonth: string) {
  if (!periods.length) return 0;
  const current = monthIndex(currentMonth);
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;

  periods.forEach((period, index) => {
    const start = monthIndex(period.start);
    const end = monthIndex(period.end);
    const distance = current < start ? start - current : current > end ? current - end : 0;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  });

  return bestIndex;
}
