import { dubaiTime } from "./consultation.js";
export const kinds = ["Site visit", "Extra hours", "Handover"] as const;
export type VisitKind = (typeof kinds)[number];
export type Rates = {
  first: number;
  extra: number;
  min: number;
  max: number;
  open: number;
  close: number;
  eligible: VisitKind[];
  start: string;
  end: string;
};
export type Window = { start: string; minutes: number };
export type RequestStatus =
  "Received" | "Seen" | "Accepted" | "Declined" | "Cancelled" | "Completed";
export type Visit = Window & {
  id: string;
  kind: VisitKind;
  status: RequestStatus;
  location: string;
  purpose: string;
  limit: number;
  credit: boolean;
  estimate?: number;
  limitFils?: number;
  eta?: string;
  short?: boolean;
  settled?: number;
  consent?: {
    by: string;
    at: string;
    terms: ServiceTerms;
    first: number;
    extra: number;
    outside: number;
    rush: number;
    maxOutside: number;
    held: number;
  };
  history: { at: string; event: string }[];
};
export type Work = {
  row: string;
  date: string;
  start: string;
  end: string;
  location: string;
  service: string;
  detail: string;
  included: number;
  billable: number;
  opening?: boolean;
  excluded?: number;
  until?: string;
};
export type Part = {
  id: string;
  category: string;
  asOf: string;
  name: string;
  qty: string;
  status: string;
  detail: string;
};
export type Member = {
  id: string;
  email: string;
  lead: boolean;
  finance: boolean;
  remindersApproved?: { by: string; at: string };
};
export type Resource = {
  key: string;
  title: string;
  kind: "Quote" | "Invoice" | "Project";
};
export type Content = {
  locations: { name: string; visits: number }[];
  completed: number;
  total: number;
  inventoryNote: string;
  title: string;
  summary: string;
  scope: { name: string; done: boolean }[];
  log: Work[];
  inventory: Part[];
  documents: Resource[];
  financial: string[];
};
export type Suggestion = {
  id: string;
  at: string;
  start: string;
  minutes: number;
  location: string;
  purpose: string;
  closed: boolean;
};
export type Audit = { at: string; by: string; action: string; target: string };
export type Project = Content & {
  audit: Audit[];
  suggestions: Suggestion[];
  deadlines: string[];
  rates: Rates;
  members: Member[];
  visits: Visit[];
  updates: { at: string; text: string }[];
};
export type ProjectMedia = {
  banner: string;
  brand: string;
  rights: string;
  items: {
    id: string;
    row?: string;
    date: string;
    time?: string;
    title: string;
    note: string;
    kind: "photo" | "video";
  }[];
};
export type ProjectView = Omit<
  Project,
  "members" | "rates" | "audit" | "deadlines"
> & {
  media?: ProjectMedia;
  audit?: Audit[];
  id: string;
  version: number;
  members?: Member[];
  rates?: Rates;
  owner: boolean;
  staff: boolean;
  lead: boolean;
  finance: boolean;
  billing?: import("./eventBilling.js").BillingView;
  paused?: boolean;
  terms?: ServiceTerms;
  busy: Window[];
};
export const stamp = (time: string) => Date.parse(dubaiTime(time));
export const active = (v: Visit) =>
  ["Received", "Seen", "Accepted"].includes(v.status);
export const overlap = (a: Window, b: Window) =>
  stamp(a.start) < stamp(b.start) + b.minutes * 60000 &&
  stamp(b.start) < stamp(a.start) + a.minutes * 60000;
export function usable(visits: Visit[], skip?: string) {
  return !visits.some(
    (v) => v.id !== skip && v.credit && (active(v) || v.status === "Completed"),
  );
}
export function estimate(
  r: Rates,
  kind: VisitKind,
  minutes: number,
  available: boolean,
) {
  const credit = available && r.eligible.includes(kind);
  const extra = kind === "Extra hours" && !credit;
  const total = extra
    ? Math.round((minutes * r.extra) / 60)
    : (credit ? 0 : r.first) +
      Math.round((Math.max(0, minutes - 60) * r.extra) / 60);
  return { credit, estimate: total };
}
export const notice = 86400000;
export function allowed(
  r: Rates,
  w: Window,
  now: number,
  blocked: Window[],
  path: TimePath = "standard",
) {
  const day = w.start.slice(0, 10),
    minute = Number(w.start.slice(11, 13)) * 60 + Number(w.start.slice(-2));
  return (
    day >= r.start &&
    day <= r.end &&
    minute >= r.open &&
    minute % 30 === 0 &&
    minute + w.minutes <= r.close &&
    w.minutes >= r.min &&
    w.minutes <= r.max &&
    (path === "standard"
      ? stamp(w.start) >= now + notice
      : stamp(w.start) > now && stamp(w.start) < now + notice) &&
    !blocked.some((b) => overlap(b, w))
  );
}
export function localTime(ms: number) {
  return new Date(ms + 14400000).toISOString().slice(0, 16);
}

export type ServiceTerms = {
  version: string;
  from: number;
  until: number;
  outside: number;
  rush: number;
  reserveMinimum: number;
};
export type TimePath = "standard" | "short";
export function visitPrice(
  r: Rates,
  terms: ServiceTerms,
  kind: VisitKind,
  slot: Window,
  available: boolean,
  now: number,
) {
  const base = estimate(r, kind, slot.minutes, available);
  const time = stamp(slot.start);
  const delta = time - now;
  const start = (time - stamp(slot.start.slice(0, 10) + "T00:00")) / 60000;
  const today = localTime(now).slice(0, 10);
  const overnight =
    now >= stamp(today + "T00:00") + terms.until * 60000 &&
    slot.start.slice(0, 10) === localTime(now + notice).slice(0, 10) &&
    start < 720;
  const urgent = delta < notice;
  const rush = !overnight && delta <= 3600000 ? terms.rush : 0;
  const outside =
    start < terms.from || start + slot.minutes > terms.until
      ? terms.outside
      : 0;
  return {
    credit: base.credit,
    estimate: base.estimate + rush + outside,
    base: base.estimate,
    rush,
    outside,
    urgent,
    overnight,
  };
}
export function termsKey(r: Rates, terms: ServiceTerms) {
  return [
    terms.version,
    terms.from,
    terms.until,
    terms.outside,
    terms.rush,
    terms.reserveMinimum,
    r.first,
    r.extra,
  ].join("/");
}
