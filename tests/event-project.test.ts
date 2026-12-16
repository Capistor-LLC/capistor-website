import { it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import {
  eventProject,
  applyChange,
  projectView,
} from "../server/event-project.js";
import { append, type RecordData } from "../server/event-ledger.js";
import { type Context } from "../server/auth.js";
import { projectCounts } from "../server/project-alerts.js";
import { OWNER_EMAIL } from "../server/owner.js";
import {
  stamp,
  estimate,
  usable,
  type Rates,
} from "../src/commerce/eventVisitModel.js";

const ops = { staff: false, lead: false, finance: false, owner: false },
  lead = { ...ops, lead: true },
  owner = { ...ops, staff: true, owner: true, finance: true };
const rates: Rates = {
  first: 30000,
  extra: 20000,
  min: 15,
  max: 480,
  open: 480,
  close: 1320,
  eligible: ["Site visit", "Handover"],
  start: "2030-02-01",
  end: "2030-02-28",
};
const request = {
  action: "request",
  kind: "Site visit",
  minutes: 90,
  limit: 30,
  start: "2030-02-03T10:00",
  location: "Site A",
  purpose: "Service",
  credit: true,
  estimate: 10000,
  limitFils: 20000,
} as const;
const now = stamp(request.start) - 86400000;
function fixture() {
  return {
    id: randomUUID(),
    version: 1,
    ledger: { rows: [], profile: { notes: "never expose" } },
    project: {
      rates: { ...rates },
      title: "Demo",
      inventory: [],
      locations: [{ name: "Site A", visits: 3 }],
      members: [],
      financial: ["never expose"],
      audit: [{ by: "never expose" }],
      visits: [],
      log: [],
      scope: [],
      suggestions: [],
      updates: [],
      documents: [
        { key: randomUUID(), kind: "Project" },
        { key: randomUUID(), kind: "Invoice", title: "never expose" },
      ],
    },
  } as unknown as RecordData;
}
it("validates lead, Dubai cutoff, calendar, extension, prices and visit credit", () => {
  const r = fixture();
  expect(() => applyChange(r, ops, request, [], now)).toThrow();
  expect(() => applyChange(r, lead, request, [], now + 1)).toThrow();
  expect(() =>
    applyChange(
      r,
      lead,
      request,
      [{ start: "2030-02-03T11:45", minutes: 60 }],
      now,
    ),
  ).toThrow();
  expect(() =>
    applyChange(r, lead, { ...request, limitFils: 0 }, [], now),
  ).toThrow();
  applyChange(r, lead, request, [], now);
  const visits = r.project!.visits;
  expect(usable(visits)).toBe(false);
  expect(() =>
    applyChange(r, lead, { ...request, start: "2030-02-04T10:00" }, [], now),
  ).toThrow();
  expect(() =>
    applyChange(
      r,
      lead,
      { ...request, credit: false, estimate: 40000, limitFils: 50000 },
      [],
      now,
    ),
  ).toThrow();
  const move = { ...request, start: "2030-02-05T10:00", replace: visits[0].id };
  expect(() => applyChange(r, lead, move, [], now + 1)).toThrow();
  applyChange(r, lead, move, [], now);
  expect(visits[1].status).toBe("Cancelled");
  expect(visits[0].credit).toBe(true);
  const cancel = { action: "cancel", visit: visits[0].id } as const;
  expect(() =>
    applyChange(r, lead, cancel, [], stamp(move.start) - 1),
  ).toThrow();
  applyChange(r, lead, cancel, [], now);
  expect(usable(visits)).toBe(true);
  expect(estimate(rates, "Extra hours", 30, true)).toEqual({
    credit: false,
    estimate: 10000,
  });
  expect(estimate(rates, "Handover", 90, false)).toEqual({
    credit: false,
    estimate: 40000,
  });
  expect(r.ledger.rows).toHaveLength(0);
});
it("reserves on submission, releases on decline and consumes only after completion", () => {
  const r = fixture(),
    p = r.project!;
  applyChange(r, lead, request, [], now);
  const status = (
    status: "Seen" | "Accepted" | "Declined" | "Completed" | "ETA",
    at = now,
    a = owner,
  ) =>
    applyChange(
      r,
      a,
      {
        action: "status",
        visit: p.visits[0].id,
        status,
        message: "",
        eta: request.start,
      },
      [],
      at,
    );
  expect(() => status("Accepted")).toThrow();
  expect(() => status("Seen", now, { ...owner, owner: false })).toThrow();
  status("Declined");
  expect(usable(p.visits)).toBe(true);
  applyChange(r, lead, request, [], now);
  status("Seen");
  status("Accepted");
  status("ETA");
  expect(() => status("Completed")).toThrow();
  status("Completed", stamp(request.start));
  expect(usable(p.visits)).toBe(false);
  expect(() => status("Completed", stamp(request.start))).toThrow();
  expect(p.visits[0].history).toHaveLength(5);
  expect(r.ledger.rows).toHaveLength(0);
  const v = p.visits[0];
  p.visits.push(
    { ...v, kind: "Extra hours" },
    { ...v, kind: "Handover", location: "Site B" },
    { ...v, location: "site   a " },
  );
  expect(projectView(r, ops, []).locations).toEqual([
    { name: "Site A", visits: 5 },
    { name: "Site B", visits: 1 },
  ]);
  expect(p.locations[0].visits).toBe(3);
});
it("suggestions do not book, and access projections omit confidential fields", () => {
  const r = fixture();
  applyChange(r, ops, { ...request, action: "suggest" }, [], now);
  expect(r.project!.visits.length).toBe(0);
  applyChange(
    r,
    lead,
    { ...request, suggestion: r.project!.suggestions[0].id },
    [],
    now,
  );
  expect(r.project!.suggestions[0].closed).toBe(true);
  const operations = projectView(r, ops, []),
    planning = projectView(r, lead, []);
  expect(JSON.stringify(operations)).not.toMatch(
    /never expose|estimate|limitFils|rates|members|audit/,
  );
  expect(JSON.stringify(planning)).not.toMatch(/never expose|members|audit/);
  expect(planning.visits[0].estimate).toBe(10000);
  expect(projectView(r, { ...lead, finance: true }, []).documents.length).toBe(
    2,
  );
});
it("rechecks verified membership and finance on every file, and rejects competing commits", async () => {
  const r = fixture(),
    member = {
      id: randomUUID(),
      email: "test@example.test",
      lead: false,
      finance: false,
    };
  r.project!.members.push(member);
  const saved = new Map<string, Blob>();
  const from = () => ({
    upload: async (k: string, b: Buffer) => {
      if (saved.has(k)) return { error: { message: "Duplicate" } };
      saved.set(k, new Blob([b.toString()]));
      return { data: { path: k } };
    },
    list: async (path: string) => ({
      data: [...saved.keys()]
        .filter((k) => k.startsWith(path + "/"))
        .sort()
        .reverse()
        .map((k) => ({ name: k.split("/").pop() })),
    }),
    download: async (k: string) => ({ data: saved.get(k) }),
  });
  const ctx = {
    user: { ...member, email_confirmed_at: "verified" },
    role: null,
    db: { storage: { from } },
  } as unknown as Context;
  const store = ctx.db.storage;
  await append(store, r);
  const open = { action: "open", id: r.id };
  await expect(eventProject(ctx, open)).resolves.toMatchObject({
    finance: false,
  });
  await expect(
    eventProject(ctx, { ...open, preview: "billing" }),
  ).rejects.toThrow();
  await expect(
    eventProject(
      { ...ctx, user: { ...ctx.user, email: "other@example.test" } },
      open,
    ),
  ).rejects.toThrow();
  await expect(
    eventProject(
      { ...ctx, user: { ...ctx.user, email_confirmed_at: undefined } },
      open,
    ),
  ).rejects.toThrow();
  const resource = {
    ...open,
    action: "file",
    key: r.project!.documents[1].key,
  };
  saved.set(r.id + "/portal/" + resource.key + ".pdf", new Blob(["pdf"]));
  await expect(eventProject(ctx, resource)).rejects.toThrow();
  member.finance = true;
  r.version++;
  await append(store, r);
  await expect(eventProject(ctx, resource)).resolves.toEqual(
    Buffer.from("pdf"),
  );
  r.project!.members = [];
  r.version++;
  const results = await Promise.allSettled([
    append(store, r),
    append(store, r),
  ]);
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  await expect(eventProject(ctx, resource)).rejects.toThrow();
  await expect(eventProject(ctx, open)).rejects.toThrow();
});
it("emails only fixed labels and counts for a half-open interval", () => {
  const digest = projectCounts(now, now + 600000);
  digest.action("ETA", new Date(now + 600000).toISOString());
  expect(digest.email()).toBeNull();
  digest.action("sensitive name", new Date(now).toISOString());
  digest.deadline("Meeting", now + 86400000);
  const msg = digest.email()!;
  expect(msg.to).toEqual([OWNER_EMAIL]);
  expect(msg.text).toContain("in 24 hours");
  expect(msg.text).not.toMatch(/sensitive name|ETA/);
});
