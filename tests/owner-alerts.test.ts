import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { activityEmail, notifyOwner } from "../server/owner-alerts.js";
import { sendZoho, connectZoho } from "../server/zoho.js";
import { recordWebAnalytics } from "../server/analytics.js";
import { randomUUID } from "node:crypto";

vi.mock("../server/zoho.js", () => ({
  sendZoho: vi.fn(),
  connectZoho: vi.fn(async () => ({ close: vi.fn() })),
}));
const from = Date.parse("2026-12-15T17:00:00Z");
const iso = (n: number) => new Date(from + n * 60000).toISOString();
const until = from + 600000;
const inbox = "krish.shoaib55@gmail.com";
const visit = (n: number, page = "/", browser_id = "never-email-this-id") => ({
  created_at: iso(n),
  page,
  browser_id,
  language: "ar",
  search_source: "google_ads",
});

it("counts an arrival on a service once, ignores private paths, and includes the route and source without IDs", () => {
  const mail = activityEmail(
    [
      visit(0, "/services/3d-printing"),
      visit(1, "/services/3d-printing"),
      visit(2, "/portal/orders/private", "private"),
      visit(3, "/services/name?secret", "unknown"),
      visit(10, "/", "after"),
    ],
    [],
    from,
    until,
  );
  expect(mail?.subject).toBe("Capistor · 1 visit · 1 service view");
  expect(mail?.text).toContain("21:00");
  expect(mail?.text).toContain("3D printing");
  expect(mail?.text).toContain("Arabic / google ads");
  expect(mail?.text).not.toMatch(/never-email|private|secret|after|browser_id/);
  expect(mail?.to).toEqual([inbox]);
});

it("joins refreshes across windows but shows a different service and a returning visitor after inactivity", () => {
  const rows = [
    visit(-10),
    visit(-9, "/services/hourly-engineering"),
    visit(0),
    visit(1, "/services/hourly-engineering"),
  ];
  expect(activityEmail(rows, [], from, until)).toBeNull();
  const msg = activityEmail(
    [
      ...rows,
      visit(2, "/services/hardware-idea-review"),
      visit(3, "/about", "another"),
    ],
    [],
    from,
    until,
  );
  expect(msg?.subject).toContain("1 visit · 1 service view");
  expect(msg?.text).toContain("Hardware idea review");
  expect(msg?.text).not.toContain("Hourly engineering");
  expect(
    activityEmail([visit(-30), visit(0)], [], from, until)?.subject,
  ).toContain("1 visit");
});

it("accepts the public print calculator and drops known crawler traffic", async () => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
  const db = {
    rpc: vi.fn(async () => ({ data: true })),
    from: vi.fn(() => ({ upsert: vi.fn(async () => ({ data: null })) })),
  };
  const input = Buffer.from(
    JSON.stringify({
      consent: true,
      anonymous_id: randomUUID(),
      event_type: "visit",
      path: "/ar/services/3d-printing",
    }),
  );
  const record = (agent: string) =>
    recordWebAnalytics(
      db as unknown as Parameters<typeof recordWebAnalytics>[0],
      input,
      undefined,
      agent,
    );
  expect((await record("Googlebot/2.1")).recorded).toBe(false);
  expect((await record("Mozilla/5.0 Chrome/131.0")).recorded).toBe(true);
  expect(db.from).toHaveBeenCalledTimes(1);
  expect(db.from).toHaveBeenCalledWith("website_events");
});

const signup = {
  id: "client",
  email: "sensitive@example.org",
  created_at: iso(-1),
  email_confirmed_at: iso(2),
};
function fixture(since = from - 120000) {
  let cursor = JSON.stringify({ since, through: from });
  const download = vi.fn(async () => ({ data: { text: async () => cursor } }));
  const update = vi.fn(async (_file: string, bytes: Buffer) => {
    cursor = bytes.toString();
    return { data: {} };
  });
  const staff = [
    { user_id: "boss", email: inbox, role: "owner", active: true },
  ];
  const visits: ReturnType<typeof visit>[] = [];
  const fromTable = (name: string) => {
    const chain = {
      select: () => chain,
      order: () => chain,
      gte: () => chain,
      lt: () => chain,
      eq: () => chain,
      range: async () => ({ data: name === "staff_members" ? staff : visits }),
    };
    return chain;
  };
  const listUsers = vi.fn(async () => ({
    data: {
      users: [
        signup,
        { ...signup, id: "boss" },
        { ...signup, id: "wait", email_confirmed_at: null },
        { ...signup, id: "past", created_at: iso(-90) },
        { ...signup, id: "invited", invited_at: iso(0) },
      ],
    },
  }));
  const rpc = vi.fn(async () => ({ data: true }));
  const db = {
    rpc,
    from: fromTable,
    storage: { from: () => ({ download, update }) },
    auth: { admin: { listUsers } },
  };
  return {
    run: () =>
      notifyOwner(
        db as unknown as Parameters<typeof notifyOwner>[0],
        until + 15000,
      ),
    read: () => JSON.parse(cursor),
    staff,
    visits,
    update,
    listUsers,
    rpc,
  };
}
beforeEach(() => {
  vi.stubEnv("DEPLOYMENT_ENV", "production");
  vi.stubEnv("STRIPE_MODE", "live");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it("sends only to the active owner, includes first verification and combines site activity", async () => {
  const f = fixture();
  f.visits.push(visit(3));
  await f.run();
  await f.run();
  expect(sendZoho).toHaveBeenCalledTimes(1);
  expect(sendZoho).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      to: [inbox],
      subject: "Capistor · 1 new account · 1 visit",
    }),
  );
  expect(JSON.stringify(vi.mocked(sendZoho).mock.calls)).not.toContain(
    signup.email,
  );
  expect(f.read().through).toBe(until);
  expect(f.read().sentAt).toBeTruthy();
});
it("retries the same Zoho message after a temporary failure without storing email or activity", async () => {
  const f = fixture();
  vi.mocked(sendZoho).mockRejectedValueOnce(new Error("offline"));
  await expect(f.run()).rejects.toThrow("offline");
  expect(f.read().through).toBe(from);
  expect(JSON.stringify(f.read())).not.toContain("client");
  const id = f.read().pending.id;
  await f.run();
  expect(vi.mocked(sendZoho).mock.calls.map((c) => c[0])).toEqual([id, id]);
  expect(f.read().pending).toBeUndefined();
});
it("stays silent for empty windows, locked jobs, disabled owners and preview deployments", async () => {
  const f = fixture();
  f.listUsers.mockResolvedValueOnce({ data: { users: [] } });
  await f.run();
  expect(f.read().through).toBe(until);
  const g = fixture();
  g.rpc.mockResolvedValueOnce({ data: false });
  await g.run();
  g.staff[0].active = false;
  await g.run();
  expect(g.listUsers).not.toHaveBeenCalled();
  vi.stubEnv("DEPLOYMENT_ENV", "preview");
  await fixture().run();
  expect(sendZoho).not.toHaveBeenCalled();
});

it("checks Zoho without sending a message when the first window is quiet", async () => {
  const f = fixture(from);
  await f.run();
  expect(connectZoho).toHaveBeenCalledTimes(1);
  expect(sendZoho).not.toHaveBeenCalled();
  expect(f.read().through).toBe(until);
});
