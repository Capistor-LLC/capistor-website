import { it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import {
  manageEvents,
  readReport,
  validateLedger,
} from "../server/event-ledger.js";
import {
  totals,
  issues,
  suggest,
  statement,
  type Entry,
  type Ledger,
} from "../src/commerce/eventLedger.js";
import type { Context } from "../server/auth.js";

const profile = {
  client: "Example",
  project: "Test",
  ref: "T",
  bank: "BANK-PRIVATE",
  notes: "PRIVATE",
  contact: "PRIVATE",
  first: 30000,
  extra: 20000,
  remote: 9000,
};
const row = (kind: Entry["kind"], start = "", end = "", amount = 0): Entry => ({
  kind,
  id: randomUUID(),
  text: "Example",
  date: "2026-01-10",
  visible: true,
  amount,
  cost: 0,
  start,
  end,
  state: amount ? "Approved" : "Logged",
});
const rows = [
  row("Call-out", "08:40"),
  row("Remote", "08:40", "09:30"),
  row("Travel", "09:30", "10:30"),
  row("On site", "10:30", "17:30"),
  row("Travel", "17:30", "19:00"),
  row("Remote", "19:00", "23:16"),
  row("Call", "15:00", "15:20"),
];
it("uses elapsed minutes and counts calls separately from work", () => {
  expect(issues(rows)).toBe("");
  expect(totals(rows)).toMatchObject({
    time: 876,
    site: 420,
    calls: 1,
    visits: 1,
  });
  expect(suggest(rows[3], profile)).toBe(150000);
  expect(suggest(row("On site", "13:30", "15:00"), profile)).toBe(40000);
  expect(suggest(row("On site", "09:00", "09:01"), profile)).toBe(30000);
  expect(issues([...rows, row("Remote", "09:00", "10:00")])).toMatch(/overlap/);
  expect(issues([row("Remote", "23:59", "00:10")])).toMatch(/after/);
  expect(issues([row("Remote", "23:59", "24:00")])).toBe("");
});
const proposal: Entry = {
  ...row("Expense", "", "", 40000),
  state: "Proposed",
  cost: 25000,
};
const ledger: Ledger = {
  profile,
  rows: [
    row("Service", "", "", 100000),
    row("Payment", "", "", 100000),
    proposal,
    { ...row("Request"), visible: false, text: "PRIVATE" },
  ],
  files: [],
};
it("excludes proposals from the confirmed balance and preserves credits", () => {
  expect(totals(ledger.rows)).toMatchObject({
    balance: 0,
    proposed: 40000,
    cost: 25000,
  });
  expect(
    totals([
      ...ledger.rows,
      row("Credit", "", "", 5000),
      row("Refund", "", "", 2000),
    ]),
  ).toMatchObject({ balance: -3000 });
  expect(statement(ledger, "T", false).rows).toHaveLength(2);
  expect(() =>
    validateLedger(
      {
        ...ledger,
        files: [
          {
            key: randomUUID(),
            name: "fake.pdf",
            date: "2026-01-10",
            visible: true,
          },
        ],
      },
      ledger,
    ),
  ).toThrow();
});
it("pins the public snapshot, rejects edits, limits staff, prevents overwrites and revokes", async () => {
  const map = new Map<string, Blob>();
  const from = () => ({
    upload: async (path: string, bytes: Buffer) => {
      if (map.has(path)) return { error: { message: "Duplicate" } };
      map.set(path, new Blob([bytes.toString()]));
      return { data: { path } };
    },
    download: async (path: string) => ({ data: map.get(path) }),
    list: async (path: string) => ({
      data: [...map.keys()]
        .filter((k) => k.startsWith(path + "/"))
        .sort()
        .reverse()
        .map((k) => ({ name: k.split("/").pop() })),
    }),
  });
  const ctx = {
    db: { storage: { from } },
    role: "owner",
    isAdmin: true,
    aal: "aal2",
    user: { id: randomUUID() },
  } as unknown as Context;
  const create = { action: "create", data: ledger };
  await expect(
    manageEvents({ ...ctx, role: "support" }, create),
  ).rejects.toThrow();
  await expect(manageEvents({ ...ctx, aal: "aal1" }, create)).rejects.toThrow();
  const account = await manageEvents(ctx, create);
  if (!("id" in account)) throw Error();
  const id = account.id;
  const shared = await manageEvents(ctx, { id, version: 1, action: "share" });
  if (!("link" in shared)) throw Error();
  const key = { id, token: shared.link!.split(".")[1] };
  const report = (extra = {}) =>
    readReport({ ...key, ...extra }, ctx.db.storage);
  expect(JSON.stringify(await report())).not.toContain("PRIVATE");
  expect(JSON.stringify(await report())).not.toContain("25000");
  await expect(report({ token: "a".repeat(64) })).rejects.toThrow();
  await expect(report({ key: randomUUID() })).rejects.toThrow();
  await expect(report({ action: "save" })).rejects.toThrow();
  const save = {
    id,
    version: 2,
    action: "save",
    data: { ...ledger, rows: [] },
  };
  const updates = await Promise.allSettled([
    manageEvents(ctx, save),
    manageEvents(ctx, save),
  ]);
  expect(updates.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(await report()).toMatchObject({
    client: "Example",
    rows: expect.arrayContaining([
      expect.objectContaining({ kind: "Service" }),
    ]),
  });
  await manageEvents(ctx, { action: "refresh", id, version: 3 });
  expect(await report()).toMatchObject({ rows: [] });
  await manageEvents(ctx, { action: "revoke", id, version: 4 });
  await expect(report()).rejects.toThrow();
});
it("separates sourcing time, charges and travel and respects missing rates", () => {
  const source = row("Sourcing", "12:00", "15:30");
  expect(suggest(source, profile)).toBe(0);
  expect(suggest(source, { ...profile, sourcing: 12000 })).toBe(42000);
  expect(issues([source, row("Travel", "11:30", "12:01")])).toMatch(/overlap/);
  const records = [
    row("Travel", "10:00", "10:45"),
    row("On site", "10:45", "12:00", 35000),
    { ...source, amount: 42000, state: "Proposed" as const },
  ];
  expect(totals(records)).toMatchObject({
    time: 330,
    travel: 45,
    site: 75,
    sourcing: 210,
    approvedMinutes: 75,
    proposedMinutes: 210,
    balance: 35000,
    proposed: 42000,
  });
});
