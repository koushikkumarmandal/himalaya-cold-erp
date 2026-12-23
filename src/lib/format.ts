import { compactInr, formatDate, formatDateTime, formatTime, inr, num } from "@/lib/dates";

/** Short display formatters shared by pages. */
export const fmt = {
  date: formatDate,
  datetime: formatDateTime,
  time: formatTime,
  inr,
  num,
  compactInr,
  kg: (v: number | string | null | undefined) => `${num(v)} kg`,
  title: (v: string | null | undefined) => (v ? v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "—"),
};
