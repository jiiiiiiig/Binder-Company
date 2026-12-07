export const TIMELINE_START_YEAR = 2024;
export const STORED_MONTH_COUNT = 120;

export function yearMonth(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function validateTimelineStartYear(value:unknown):number {
  const year=typeof value==='string'&&/^\d{4}$/.test(value)?Number(value):value;
  if(typeof year!=='number'||!Number.isSafeInteger(year)||year<TIMELINE_START_YEAR||year>2199)throw new Error('회사 시작 연도를 확인하지 못했습니다.');
  return year;
}

export function timelineMonths(focusYear: number,startYear=TIMELINE_START_YEAR) {
  const first=validateTimelineStartYear(startYear);
  const endYear = Math.max(focusYear + 2, first + 4);
  return Array.from({length:(endYear - first + 1) * 12}, (_, index) =>
    yearMonth(first + Math.floor(index / 12), (index % 12) + 1),
  );
}

export function monthsInRange(start: string, end: string) {
  const [startYear,startMonth]=start.split("-").map(Number);
  const [endYear,endMonth]=end.split("-").map(Number);
  const count=Math.max(0,(endYear-startYear)*12+endMonth-startMonth+1);
  return Array.from({length:count},(_,index)=>
    yearMonth(startYear+Math.floor((startMonth-1+index)/12),((startMonth-1+index)%12)+1),
  );
}

export function focusYearScrollLeft(monthKeys: string[], widths: number[], prefix: number, focusYear: number) {
  const monthIndex = monthKeys.indexOf(`${focusYear}-01`);
  return monthIndex < 1 ? 0 : widths.slice(prefix, prefix + monthIndex).reduce((sum, width) => sum + width, 0);
}
