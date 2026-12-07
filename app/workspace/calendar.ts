import { timelineStartYear } from "../runtime-environment";
import { STORED_MONTH_COUNT, yearMonth } from "../timeline";

export const DATA_START_YEAR = timelineStartYear,
  DATA_MONTH_COUNT = STORED_MONTH_COUNT,
  ym = yearMonth;

export const emptyRates = () =>
  Object.fromEntries(
    Array.from({ length: DATA_MONTH_COUNT }, (_, i) => [
      ym(DATA_START_YEAR + Math.floor(i / 12), (i % 12) + 1),
      0,
    ]),
  );
