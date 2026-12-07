import { ceilToTwoDecimals } from "../expense-model";

export const tk = (n: number) =>
    Number.isFinite(n) ? Math.round(n).toLocaleString("ko-KR") : "확인 필요",
  won = (n: number) =>
    Number.isFinite(n)
      ? Math.round(n).toLocaleString("ko-KR") + "원"
      : "확인 필요",
  num = (s: string) => Number(s.replaceAll(",", "")) || 0;

export const ceil2 = ceilToTwoDecimals,
  percent = (n: number) =>
    Number.isFinite(n) ? `${ceil2(n).toFixed(2)}%` : "확인 필요",
  raw10 = (n: number) => Number(n.toFixed(10)).toString();

export const uid = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const formatActivityTime = (value: string) =>
  new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

export const displayValue = (value: unknown) =>
  value === undefined
    ? "없음"
    : value === null
      ? "없음"
      : typeof value === "boolean"
        ? value
          ? "예"
          : "아니오"
        : typeof value === "object"
          ? "여러 항목"
          : String(value);
