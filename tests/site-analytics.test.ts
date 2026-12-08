import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { analyticsPath } from "../src/commerce/analyticsPaths.js";
import { recordWebAnalytics } from "../server/analytics.js";

const browser = randomUUID();
const first = randomUUID();
const sent = { consent: true, anonymous_id: browser, event_id: first, path: "/ar/services", event_type: "visit" };
const body = (overrides: Record<string, unknown>) => Buffer.from(JSON.stringify({ ...sent, ...overrides }));
function storage() {
  const ok = { error: null, data: true };
  const then = async () => ok;
  const upsert = vi.fn(then);
  const from = vi.fn(() => ({ upsert }));
  const rpc = vi.fn(then);
  return { from, rpc, upsert };
}
type Database = Parameters<typeof recordWebAnalytics>[0];

describe("Consent analytics ingestion", () => {
  it("only accepts known public route families and drops private paths", async () => {
    expect(analyticsPath("/ar/services")).toEqual({ lang: "ar", pathname: "/services" });
    for (const path of ["/portal/orders/test-123", "/ar/login", "/feedback/abc", "/services?name=x", "/work/one#secret", "/ar/checkout/secret"]) {
      const db = storage();
      expect(await recordWebAnalytics(db as unknown as Database, body({ path }), undefined)).toMatchObject({ recorded: false });
      expect(db.from).not.toHaveBeenCalled();
    }
    const db = storage();
    await expect(recordWebAnalytics(db as unknown as Database, body({ consent: false }), undefined)).rejects.toThrow();
    expect(db.from).not.toHaveBeenCalled();
  });
  it("drops private metadata and applies a pseudonymous rate bucket", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "analytics-test-key");
    try {
      const db = storage();
      expect(await recordWebAnalytics(db as unknown as Database, body({
        metadata: { search_source: "google_ads", order: randomUUID(), email: "test@example.com" },
      }), "192.0.2.11")).toMatchObject({ recorded: true });
      expect(db.upsert.mock.calls[0]).toEqual([{
        event_id: first, browser_id: browser, event_type: "visit", page: "/services",
        language: "ar", search_source: "google_ads", elapsed_ms: null, ttfb_ms: null,
      }, { onConflict: "event_id", ignoreDuplicates: true }]);
      expect(db.rpc.mock.calls[0]).toEqual([
        "consume_api_limit", { p_key: expect.stringMatching(/^site-analytics:[a-f0-9]{64}$/), p_limit: 240, p_seconds: 900 },
      ]);
    } finally { vi.unstubAllEnvs(); }
  });
});

describe("Website analytics database", () => {
  let db: PGlite;
  const key = "3f".repeat(32);
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.client_orders(status text, payment_status text, created_at timestamptz not null default now());
      create table public.api_limits(key text primary key, resets_at timestamptz);
      grant select on public.client_orders to service_role;
    `);
    await db.exec(readFileSync("supabase/migrations/0012_site_analytics.sql", "utf8"));
    await db.query("insert into public.website_probe_sources(name, key_hash) values ('github-actions', sha256(convert_to($1, 'UTF8')))", [key]);
  });
  afterAll(async () => { await db.close(); });
  it("keeps the probe ingest write-only and deduplicates retried observations", async () => {
    await db.exec("set role anon");
    try {
      await expect(db.query("select * from website_probes")).rejects.toThrow(/permission denied/);
      await expect(db.query("select website_analytics_overview()")).rejects.toThrow(/permission denied/);
      await expect(db.query("select record_website_probe($1,'42:1','homepage','ok',200::smallint,15)", ["0".repeat(64)])).rejects.toThrow(/Monitor authentication failed/);
      await expect(db.query("select record_website_probe($1,'42:1','homepage','ok',200::smallint,15)", [key])).resolves.toBeDefined();
      await expect(db.query("select record_website_probe($1,'42:1','homepage','timeout',null,15000)", [key])).resolves.toBeDefined();
      await expect(db.query("select record_website_probe($1,'42:2','catalogue','timeout',null,15000)", [key])).resolves.toBeDefined();
    } finally { await db.exec("reset role"); }
    expect((await db.query<{outcome:string}>("select outcome from website_probes order by target")).rows.map(row => row.outcome)).toEqual(["timeout", "ok"]);
  });
  it("returns aggregate repeated browser visits and separated timing samples", async () => {
    const second = randomUUID();
    for (const [visitor, type, elapsed, ttfb] of [
      [browser, "visit", null, null], [browser, "visit", null, null], [second, "visit", null, null],
      [browser, "document_load", 500, 80], [second, "document_load", 1500, 120], [browser, "route_transition", 120, null],
    ] as const) {
      await db.query("insert into website_events(event_id,browser_id,event_type,page,language,elapsed_ms,ttfb_ms) values($1,$2,$3,'/services','en',$4,$5)", [randomUUID(),visitor,type,elapsed,ttfb]);
    }
    await db.exec("insert into public.client_orders(status,payment_status) values ('completed','paid')");
    await db.exec("set role service_role");
    try {
      const result = await db.query<{overview:unknown}>("select website_analytics_overview() as overview");
      expect(result.rows[0].overview).toMatchObject({
        views: 3, browsers: 2, returning_browsers: 1, orders: { paid: 1, completed: 1 },
        pages: [{ page: "/services", views: 3, repeat_views: 1, document_samples: 2,
          document_p75_ms: 1250, ttfb_p75_ms: 110, transition_samples: 1, transition_p75_ms: 120 }],
        monitors: [expect.objectContaining({target:"catalogue",checks:1,passed:0}), expect.objectContaining({target:"homepage",checks:1,passed:1})],
      });
    } finally { await db.exec("reset role"); }
  });
});
