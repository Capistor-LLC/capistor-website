import { localTime, stamp } from "./eventVisitModel.js";
export type BillLine = { label: string; amount: number };
export type Bill = {
  ref: string;
  issued: string;
  due: string;
  lines: BillLine[];
  pdf?: string;
  total: number;
  paid: number;
  balance: number;
  pause: string;
};
export type BankReport = {
  id: string;
  date: string;
  amount: number;
  purpose: string;
  status: "Checking" | "Verified" | "Unmatched";
  reference?: string;
};
export type BillingView = {
  bills: Bill[];
  balance: number;
  reserve: number;
  reserved: number;
  history: { date: string; label: string; amount: number }[];
  reports: BankReport[];
  package: { ref: string; lines: BillLine[]; amount: number; terms: string };
};
export const pauseDay = (due: string) =>
  localTime(stamp(due + "T00:00") + 8 * 86400000).slice(0, 10);
export const displayDate = (day: string) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", {
    timeZone: "Asia/Dubai",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
