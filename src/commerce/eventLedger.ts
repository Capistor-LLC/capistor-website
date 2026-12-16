// AED values are integer fils. A completed visit is one time interval, never a
// second charge on top of an encompassing shift. Split overnight work at midnight.
export const kinds = [
  "Request",
  "Call",
  "Call-out",
  "On site",
  "Remote",
  "Sourcing",
  "Travel",
  "Standby",
  "Expense",
  "Service",
  "Payment",
  "Refund",
  "Credit",
  "Output",
  "Revision",
] as const;
export type Kind = (typeof kinds)[number];
export const timed: Kind[] = [
  "On site",
  "Remote",
  "Sourcing",
  "Travel",
  "Standby",
];
export type Entry = {
  id: string;
  date: string;
  start: string;
  end: string;
  kind: Kind;
  text: string;
  cost: number;
  amount: number;
  state: "Logged" | "Proposed" | "Approved";
  visible: boolean;
};
export type Profile = {
  client: string;
  project: string;
  ref: string;
  contact: string;
  notes: string;
  bank: string;
  first: number;
  extra: number;
  remote: number;
  sourcing?: number;
};
export type Attachment = {
  key: string;
  name: string;
  date: string;
  visible: boolean;
};
export type Ledger = { profile: Profile; rows: Entry[]; files: Attachment[] };
export type Statement = Pick<Profile, "client" | "project" | "ref" | "bank"> & {
  number: string;
  date: string;
  rows: Entry[];
  draft: boolean;
};
export type RecordView = {
  id: string;
  version: number;
  ledger: Ledger;
  statements: Statement[];
  shared: number;
  expires: string;
  link?: string;
  managed?: boolean;
  projectBilling?: boolean;
};
export type Report = Pick<Profile, "client" | "project" | "ref"> & {
  rows: Entry[];
  files: Attachment[];
  updated: string;
};
export const moneyAED = (fils: number) =>
  "AED " +
  (fils / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const todayDubai = () =>
  new Date(Date.now() + 14400000).toISOString().slice(0, 10);
const minute = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
export const duration = (e: Entry) =>
  e.start && e.end ? minute(e.end) - minute(e.start) : 0;
export const hours = (n: number) =>
  Math.floor(n / 60) + "h " + String(n % 60).padStart(2, "0") + "m";
export function suggest(e: Entry, p: Profile) {
  const n = duration(e);
  if (n <= 0) return 0;
  if (e.kind === "On site")
    return p.first + Math.round((Math.max(n - 60, 0) * p.extra) / 60);
  if (e.kind === "Sourcing") return Math.round((n * (p.sourcing ?? 0)) / 60);
  if (e.kind === "Remote") return Math.round((n * p.remote) / 60);
  return 0;
}
export const sortRows = (rows: Entry[]) =>
  [...rows].sort((a, b) =>
    (a.date + (a.start || "25")).localeCompare(b.date + (b.start || "25")),
  );
export function issues(rows: Entry[]) {
  const ends = new Map<string, string>();
  for (const e of sortRows(rows)) {
    if (e.end && (!e.start || duration(e) <= 0))
      return "End must be after start on the same day.";
    if (timed.includes(e.kind)) {
      if (!e.end) return "Enter both times for each work interval.";
      if (e.start < (ends.get(e.date) || ""))
        return "Work intervals overlap. Log calls and requests separately.";
      ends.set(e.date, e.end);
    }
    if (
      ["Payment", "Refund", "Credit"].includes(e.kind) &&
      (e.state !== "Approved" || !e.amount)
    )
      return "Payments, refunds and credits require a confirmed amount.";
    if (e.state === "Logged" && e.amount)
      return "Choose Proposed or Approved for a charge.";
  }
  return "";
}
export function totals(rows: Entry[]) {
  let time = 0,
    site = 0,
    sourcing = 0,
    travel = 0,
    approvedMinutes = 0,
    proposedMinutes = 0,
    cost = 0,
    approved = 0,
    proposed = 0,
    received = 0,
    calls = 0,
    visits = 0;
  for (const e of rows) {
    if (timed.includes(e.kind)) time += duration(e);
    if (e.kind === "On site") site += duration(e);
    if (e.kind === "Sourcing") sourcing += duration(e);
    if (e.kind === "Travel") travel += duration(e);
    if (timed.includes(e.kind) && e.amount > 0) {
      if (e.state === "Approved") approvedMinutes += duration(e);
      if (e.state === "Proposed") proposedMinutes += duration(e);
    }
    if (e.kind === "Call") calls++;
    if (e.kind === "Call-out") visits++;
    cost += e.cost;
    if (e.state === "Proposed") proposed += e.amount;
    if (e.state !== "Approved") continue;
    if (e.kind === "Payment") received += e.amount;
    else if (e.kind === "Refund") received -= e.amount;
    else approved += e.kind === "Credit" ? -e.amount : e.amount;
  }
  return {
    time,
    site,
    sourcing,
    travel,
    approvedMinutes,
    proposedMinutes,
    cost,
    approved,
    proposed,
    received,
    balance: approved - received,
    calls,
    visits,
  };
}
export function statement(
  l: Ledger,
  number: string,
  draft: boolean,
  date = todayDubai(),
): Statement {
  const { client, project, bank, ref } = l.profile;
  return {
    client,
    project,
    bank,
    ref,
    number,
    date,
    draft,
    rows: sortRows(l.rows)
      .filter((r) => r.visible && (draft || r.state !== "Proposed"))
      .map((r) => ({ ...r, cost: 0 })),
  };
}
export function clientReport(l: Ledger, updated: string): Report {
  const { client, project, ref } = l.profile;
  return {
    client,
    project,
    ref,
    updated,
    rows: sortRows(l.rows)
      .filter((r) => r.visible)
      .map((r) => ({ ...r, cost: 0 })),
    files: l.files.filter((f) => f.visible),
  };
}
