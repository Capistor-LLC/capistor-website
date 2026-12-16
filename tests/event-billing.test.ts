import { describe, it, expect, vi, afterEach } from "vitest";
import {
  deliverReminder,
  invoiceReminders,
  reminderStage,
} from "../server/event-reminders.js";
import { sendZoho } from "../server/zoho.js";
vi.mock("../server/zoho.js", () => ({
  sendZoho: vi.fn(),
  ConnectionFailure: class extends Error {},
}));
import { randomUUID } from "node:crypto";
import { billingView, paused } from "../server/event-billing.js";
import { applyChange, projectView } from "../server/event-project.js";
import {
  stamp,
  termsKey,
  visitPrice,
  type ServiceTerms,
  type Rates,
} from "../src/commerce/eventVisitModel.js";
import { totals } from "../src/commerce/eventLedger.js";
import type { RecordData } from "../server/event-ledger.js";
const terms: ServiceTerms = {
  version: "test",
  from: 600,
  until: 1020,
  outside: 5000,
  rush: 20000,
  reserveMinimum: 50000,
};
const rates: Rates = {
  first: 30000,
  extra: 20000,
  min: 15,
  max: 480,
  eligible: ["Site visit", "Handover"],
  open: 480,
  close: 1320,
  start: "2031-05-01",
  end: "2031-05-31",
};
const ops = { owner: false, staff: false, finance: false, lead: false },
  lead = { ...ops, lead: true },
  billing = { ...lead, finance: true },
  owner = { ...ops, finance: true, staff: true, owner: true };
const day = "2031-05-11",
  now = stamp(day + "T10:00"),
  actor = randomUUID();
const initialDue = "2031-05-18";
function fixture() {
  const rows = [
    [10000, "Service"],
    [10000, "Payment"],
    [63000, "Service"],
    [10000, "Payment"],
  ].map(([amount, kind], i) => ({
    amount,
    kind,
    date: day,
    id: "e" + i,
    state: "Approved",
    cost: 0,
    start: "",
    end: "",
  }));
  return {
    ledger: { rows },
    project: {
      locations: [],
      inventory: [],
      updates: [],
      audit: [],
      visits: [],
      suggestions: [],
      log: [],
      documents: [{ kind: "Invoice", key: randomUUID() }],
      rates,
      deadlines: [initialDue],
    },
    settlement: {
      terms,
      package: {
        ref: "PACKAGE",
        charge: "e0",
        payment: "e1",
        lines: [{ amount: 10000, label: "Package" }],
      },
      bills: [
        {
          ref: "FIRST",
          issued: day,
          due: initialDue,
          lines: [{ label: "Work", row: "e2" }],
          payments: ["e3"],
        },
      ],
      reports: [],
      receipts: [],
      draws: [],
    },
  } as unknown as RecordData;
}
const bank = (amount: number, deposit = 0, reference = "BANK1") =>
  ({
    action: "verify-bank",
    amount,
    reference,
    date: day,
    confirmed: true,
    deposit,
    allocations:
      amount > deposit ? [{ bill: "FIRST", amount: amount - deposit }] : [],
  }) as const satisfies Parameters<typeof applyChange>[2];
const booking = {
  action: "request",
  path: "short",
  start: day + "T11:00",
  minutes: 60,
  limit: 30,
  kind: "Site visit",
  location: "Venue",
  purpose: "Maintenance",
  credit: true,
  estimate: 20000,
  limitFils: 30000,
  policy: termsKey(rates, terms),
  accept: true,
} as const;
function submit(
  r: RecordData,
  b: Parameters<typeof applyChange>[2],
  a = owner,
  t = now,
) {
  applyChange(r, a, b, [], t, actor);
}
function status(
  r: RecordData,
  status: "Seen" | "Accepted" | "Completed" | "Declined",
  t = now,
  actual?: number,
  a = owner,
) {
  submit(
    r,
    {
      action: "status",
      visit: r.project!.visits[0].id,
      status,
      message: "",
      actual,
      verified: actual === undefined ? undefined : true,
    },
    a,
    t,
  );
}
describe("Event payment allocation", () => {
  it("keeps the advance and package separate and resists fraudulent and duplicate settlement", () => {
    const r = fixture();
    const report = {
      action: "transfer",
      amount: 15000,
      date: day,
      purpose: "FIRST",
      reference: "TRANSFER-1",
    } as const;
    expect(() => submit(r, report, lead)).toThrow();
    submit(r, report, billing);
    expect(billingView(r, false).balance).toBe(53000);
    expect(billingView(r, false).reports[0].reference).toBeUndefined();
    expect(() => submit(r, report, billing)).toThrow();
    const t = { ...bank(15000), report: r.settlement!.reports[0].id };
    for (const role of [ops, billing, lead, { ...owner, owner: false }])
      expect(() => submit(r, t, role)).toThrow();
    submit(r, t);
    expect(billingView(r, true)).toMatchObject({
      balance: 38000,
      reports: [{ status: "Verified" }],
    });
    expect(() => submit(r, t)).toThrow();
    expect(() => submit(r, bank(15000, 0, " bank1 "))).toThrow();
    expect(() => submit(r, bank(50000, 0, "other"))).toThrow();
    expect(totals(r.ledger.rows).balance).toBe(38000);
  });
  it("blocks new work at Dubai midnight after seven full overdue days, retains read and cancellation and restores on clearance", () => {
    const r = fixture(),
      cutoff = stamp("2031-05-26T00:00");
    submit(
      r,
      {
        ...booking,
        path: "standard",
        start: "2031-05-28T11:00",
        estimate: 0,
        limitFils: 10000,
      },
      lead,
    );
    submit(r, {
      action: "charge",
      ref: "SECOND",
      amount: 9000,
      due: "2031-05-28",
      label: "Approved work",
      confirmed: true,
    });
    expect(paused(billingView(r, true), cutoff - 1)).toBe(false);
    expect(paused(billingView(r, true), cutoff)).toBe(true);
    expect(() =>
      submit(r, { ...booking, start: "2031-05-26T01:00" }, lead, cutoff),
    ).toThrow(/paused/);
    expect(() =>
      submit(
        r,
        {
          action: "suggest",
          location: "A",
          purpose: "B",
          start: "2031-05-30T10:00",
          minutes: 60,
        },
        ops,
        cutoff,
      ),
    ).toThrow(/paused/);
    status(r, "Seen", cutoff);
    expect(() => status(r, "Accepted", cutoff)).toThrow(/paused/);
    expect(projectView(r, billing, []).documents).toHaveLength(1);
    submit(
      r,
      { action: "cancel", visit: r.project!.visits[0].id },
      lead,
      cutoff,
    );
    submit(r, bank(52999), owner, cutoff);
    expect(paused(billingView(r, true), cutoff)).toBe(true);
    submit(
      r,
      {
        ...bank(9001, 0, "deposit2"),
        allocations: [
          { bill: "FIRST", amount: 1 },
          { bill: "SECOND", amount: 9000 },
        ],
      },
      owner,
      cutoff,
    );
    expect(paused(billingView(r, true), cutoff)).toBe(false);
    expect(r.project!.deadlines).toEqual([]);
    expect(billingView(r, true).balance).toBe(0);
  });
});
describe("Future visit terms", () => {
  it("charges outside hours once, only charges rush through 60 minutes and exempts overnight requests", () => {
    const price = (start: string, minutes: number, t = now) =>
      visitPrice(rates, terms, "Site visit", { start, minutes }, false, t);
    expect(price(day + "T10:00", 420, now - 86400000).outside).toBe(0);
    expect(price(day + "T10:00", 421, now - 86400000).outside).toBe(5000);
    expect(price(day + "T11:00", 60).rush).toBe(20000);
    expect(price(day + "T11:01", 60).rush).toBe(0);
    expect(price(day + "T09:30", 60, stamp(day + "T09:00")).estimate).toBe(
      55000,
    );
    const night = stamp(day + "T20:00");
    expect(price("2031-05-12T09:00", 60, night)).toMatchObject({
      overnight: true,
      rush: 0,
      outside: 5000,
    });
    const r = fixture();
    submit(
      r,
      { ...booking, start: "2031-05-12T10:00", estimate: 0, limitFils: 10000 },
      lead,
      night,
    );
    expect(r.project!.visits[0].consent?.held).toBe(0);
    expect(() =>
      submit(
        fixture(),
        {
          ...booking,
          start: "2031-05-12T12:00",
          estimate: 0,
          limitFils: 10000,
        },
        lead,
        night,
      ),
    ).toThrow(/reserve/);
  });
  it("pins actor and terms, rejects stale estimates, hides money, and only applies actual charges once", () => {
    const r = fixture();
    expect(() => submit(r, booking, lead)).toThrow(/reserve/);
    const insufficient = fixture();
    submit(insufficient, bank(49999, 49999));
    expect(() => submit(insufficient, booking, lead)).toThrow(/reserve/);
    submit(r, bank(50000, 50000));
    expect(() =>
      submit(r, { ...booking, limit: 120, limitFils: 60000 }, lead),
    ).toThrow(/reserve/);
    for (const patch of [
      { accept: undefined },
      { policy: "earlier" },
      { estimate: 0 },
      { limitFils: 1 },
    ])
      expect(() => submit(r, { ...booking, ...patch }, lead)).toThrow();
    submit(r, booking, lead);
    expect(billingView(r, true)).toMatchObject({
      reserve: 50000,
      reserved: 30000,
      balance: 53000,
    });
    expect(r.project!.visits[0].consent).toMatchObject({
      by: actor,
      at: new Date(now).toISOString(),
      held: 30000,
    });
    expect(JSON.stringify(projectView(r, ops, []))).not.toMatch(
      /reserve|consent|FIRST|limitFils|settled/,
    );
    expect(JSON.stringify(projectView(r, lead, []))).not.toMatch(
      /BANK1|FIRST|historyOfPayments|consent|PACKAGE/,
    );
    expect(() =>
      submit(r, {
        action: "apply-reserve",
        bill: "FIRST",
        amount: 20001,
        confirmed: true,
      }),
    ).toThrow();
    status(r, "Seen");
    expect(() =>
      status(r, "Accepted", now, undefined, { ...owner, owner: false }),
    ).toThrow();
    status(r, "Accepted");
    const finish = stamp(day + "T12:30");
    expect(() =>
      status(structuredClone(r), "Completed", finish, 30001),
    ).toThrow();
    expect(() =>
      status(structuredClone(r), "Completed", finish, 20000, {
        ...owner,
        owner: false,
      }),
    ).toThrow();
    status(r, "Completed", finish, 20000);
    expect(billingView(r, true)).toMatchObject({
      reserve: 30000,
      reserved: 0,
      balance: 53000,
    });
    expect(() => status(r, "Completed", finish, 20000)).toThrow();
    expect(r.project!.deadlines).toEqual([initialDue]);
  });
  it("releases the full hold on decline or approved cancellation", () => {
    for (const cancel of [true, false]) {
      const r = fixture();
      submit(r, bank(50000, 50000));
      submit(r, booking, lead);
      if (cancel)
        submit(r, { action: "cancel", visit: r.project!.visits[0].id });
      else status(r, "Declined");
      expect(billingView(r, true)).toMatchObject({
        reserve: 50000,
        reserved: 0,
        balance: 53000,
      });
    }
  });
});

it("prevents dispatch on confirmed visits while overdue and permits collection and timely cancellation", () => {
  const r = fixture(),
    cutoff = stamp("2031-05-26T00:00");
  submit(
    r,
    {
      ...booking,
      path: "standard",
      start: "2031-05-28T11:00",
      estimate: 0,
      limitFils: 10000,
    },
    lead,
  );
  status(r, "Seen");
  status(r, "Accepted");
  const visit = r.project!.visits[0].id;
  const eta = {
    action: "status",
    visit,
    status: "ETA",
    message: "",
    eta: "2031-05-28T11:00",
  } as const;
  expect(() => submit(r, eta, owner, cutoff)).toThrow(/paused/);
  expect(() => status(r, "Completed", stamp("2031-05-28T13:00"))).toThrow(
    /paused/,
  );
  const copy = structuredClone(r);
  submit(copy, { action: "cancel", visit }, lead, cutoff);
  expect(copy.project!.visits[0].status).toBe("Cancelled");
  submit(
    r,
    {
      action: "transfer",
      date: day,
      amount: 53000,
      reference: "A010",
      purpose: "FIRST",
    },
    billing,
    cutoff,
  );
  expect(paused(billingView(r, false), cutoff)).toBe(true);
  submit(
    r,
    { ...bank(53000), report: r.settlement!.reports[0].id },
    owner,
    cutoff,
  );
  submit(r, eta, owner, cutoff);
  expect(r.project!.visits[0].eta).toBe(eta.eta);
});

describe("Private billing notices", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.clearAllMocks();
  });
  function setup() {
    const r = fixture();
    r.id = randomUUID();
    r.version = 1;
    const email = "billing@example.test";
    r.project!.members = [
      {
        id: actor,
        email,
        finance: true,
        lead: true,
        remindersApproved: {
          by: randomUUID(),
          at: new Date(now).toISOString(),
        },
      },
    ];
    const current = structuredClone(r);
    const user = {
      id: actor,
      email,
      email_confirmed_at: new Date(now).toISOString(),
    };
    const receipts = new Set<string>();
    const bucket = {
      list: async (path: string) => ({
        data: [{ name: path ? "0000000001.json" : r.id }],
      }),
      download: async () => ({ data: new Blob([JSON.stringify(current)]) }),
      upload: async (path: string) => {
        if (receipts.has(path)) return { error: { message: "Duplicate" } };
        receipts.add(path);
        return { data: { path } };
      },
    };
    const db = {
      storage: { from: () => bucket },
      auth: { admin: { getUserById: async () => ({ data: { user } }) } },
      from: () => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle: async () => ({ data: null }),
      }),
    } as unknown as Parameters<typeof deliverReminder>[0];
    return { r, current, db, user, receipts };
  }
  it("uses the oldest outstanding balance, pauses for bank review and stops once verified", () => {
    const r = fixture();
    const stage = (d: number) =>
      reminderStage(billingView(r, false), "2031-05-" + d)?.stage;
    expect([17, 18, 19, 23, 24, 25, 26].map(stage)).toEqual([
      "open",
      "due",
      "overdue",
      "overdue",
      "approaching",
      "approaching",
      "paused",
    ]);
    submit(
      r,
      {
        action: "transfer",
        date: day,
        purpose: "FIRST",
        reference: "TEST",
        amount: 53000,
      },
      billing,
    );
    expect(stage(26)).toBeUndefined();
    submit(r, { ...bank(53000), report: r.settlement!.reports[0].id });
    expect(stage(26)).toBeUndefined();
  });
  it("checks consent, role and verified identity again before delivery", async () => {
    for (const reason of [
      "no approval",
      "operations",
      "unverified",
      "mismatch",
      "revoked",
      "cleared",
      "reported",
      "no customers",
    ]) {
      const { r, current, db, user, receipts } = setup();
      if (reason === "no approval")
        delete r.project!.members[0].remindersApproved;
      if (reason === "operations") r.project!.members[0].finance = false;
      if (reason === "unverified") user.email_confirmed_at = "";
      if (reason === "mismatch") user.email = "new@example.test";
      if (reason === "revoked") current.project!.members = [];
      if (reason === "cleared") submit(current, bank(53000));
      if (reason === "reported")
        submit(
          current,
          {
            action: "transfer",
            date: day,
            purpose: "FIRST",
            reference: "TEST",
            amount: 53000,
          },
          billing,
        );
      if (reason === "no customers") r.project!.members = [];
      await deliverReminder(db, r, actor, day);
      expect(receipts.size).toBe(0);
    }
    expect(sendZoho).not.toHaveBeenCalled();
  });
  it("claims each private stage once, even with concurrent checks, without leaking references or amounts", async () => {
    const { r, db, user, receipts } = setup();
    const run = (d: string) => deliverReminder(db, r, actor, "2031-05-" + d);
    await Promise.all([run("16"), run("16")]);
    await run("17");
    expect(sendZoho).toHaveBeenCalledTimes(1);
    await run("18");
    expect(sendZoho).toHaveBeenCalledTimes(2);
    for (const [, msg] of vi.mocked(sendZoho).mock.calls) {
      expect(msg.to).toEqual([user.email]);
      expect(msg.text).toContain("https://capistortechnologies.com/portal");
      expect(msg.text + msg.subject).not.toMatch(
        /FIRST|PACKAGE|530|AED|billing@/,
      );
    }
    for (const key of receipts)
      expect(key).toMatch(/^reminders\/[a-f0-9]{64}\.json$/);
  });
  it("runs only in the live Dubai morning window and skips a project with no members", async () => {
    const { current, db } = setup();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.stubEnv("DEPLOYMENT_ENV", "preview");
    vi.stubEnv("STRIPE_MODE", "live");
    await invoiceReminders(db, now);
    vi.stubEnv("DEPLOYMENT_ENV", "production");
    vi.setSystemTime(now + 600000);
    await invoiceReminders(db, now + 600000);
    vi.setSystemTime(now);
    const members = current.project!.members;
    current.project!.members = [];
    await invoiceReminders(db, now);
    expect(sendZoho).not.toHaveBeenCalled();
    current.project!.members = members;
    await invoiceReminders(db, now);
    expect(sendZoho).toHaveBeenCalledTimes(1);
  });
});
