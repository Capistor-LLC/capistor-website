import { randomUUID } from "node:crypto";
import { describe, it, expect, afterEach, vi } from "vitest";
import { authenticate, type Context } from "../server/auth.js";
import { projectMedia } from "../server/event-media.js";
import { read, type RecordData } from "../server/event-ledger.js";
import { projectView } from "../server/event-project.js";
import { HttpError } from "../server/policy.js";
import { CUSTOMER_TERMS, REFUND_POLICY } from "../src/commerce/legalContent.js";
import { readFileSync } from "node:fs";
vi.mock("../server/auth.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/auth.js")>()),
  authenticate: vi.fn(),
}));
vi.mock("../server/event-ledger.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/event-ledger.js")>()),
  read: vi.fn(),
}));
const origin = "https://example.test";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
function setup() {
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("SUPABASE_URL", "https://storage.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-server-only");
  const member = {
    id: randomUUID(),
    email: "ops@example.test",
    finance: false,
    lead: false,
  };
  const ctx = {
    user: { ...member, email_confirmed_at: "2026-01-01" },
    db: { storage: {} },
    role: null,
    isAdmin: false,
    aal: "aal1",
  } as unknown as Context;
  const r = {
    id: randomUUID(),
    project: { members: [member], visits: [], documents: [], locations: [] },
    gallery: {
      view: {
        banner: "cover",
        brand: "Private project",
        rights: "Restricted",
        items: [{ id: "example", kind: "video" }],
      },
      files: [
        { id: "example", original: "a".repeat(64), poster: "b".repeat(64) },
      ],
    },
  } as unknown as RecordData;
  vi.mocked(authenticate).mockResolvedValue(ctx);
  vi.mocked(read).mockResolvedValue(r);
  const fetcher = vi.fn(
    async (url: URL) =>
      new Response("sample", {
        headers: {
          "Content-Type": url.pathname.endsWith(".mp4")
            ? "video/mp4"
            : "image/jpeg",
        },
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  const run = (key = "example", poster = false, headers = {}, extra = {}) =>
    projectMedia(
      new Request(origin + "/api/project-media", {
        method: "POST",
        headers: { origin, "content-type": "application/json", ...headers },
        body: JSON.stringify({ id: r.id, key, poster, ...extra }),
      }),
    );
  return { r, ctx, run, fetcher };
}
describe("Private gallery", () => {
  it("denies signed-out, nonmember, wrong email, revoked, unverified and unauthorised staff including ranges", async () => {
    const { r, ctx, run, fetcher } = setup();
    vi.mocked(authenticate).mockRejectedValueOnce(new HttpError(401, "Denied"));
    expect((await run()).status).toBe(401);
    ctx.user.email = "changed@example.test";
    expect((await run()).status).toBe(404);
    ctx.user.email = "ops@example.test";
    ctx.user.email_confirmed_at = undefined;
    expect((await run()).status).toBe(404);
    ctx.user.email_confirmed_at = "2026-01-01";
    r.project!.members = [];
    expect((await run("example", true)).status).toBe(404);
    expect((await run("example", false, { range: "bytes=0-42" })).status).toBe(
      404,
    );
    ctx.role = "owner";
    expect((await run()).status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("streams only the latest allowlisted media, rechecks access and never exposes storage paths", async () => {
    const { r, ctx, run, fetcher } = setup();
    expect((await run("../secret")).status).toBe(400);
    expect((await run("missing")).status).toBe(404);
    expect((await run("example", false, {}, { version: 1 })).status).toBe(400);
    expect((await run("example", false, { range: "bytes=0-2" })).status).toBe(
      416,
    );
    expect(
      (await run("example", false, { origin: "https://other.test" })).status,
    ).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
    const response = await run();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("Content-Type")).toBe("video/mp4");
    expect(response.headers.get("Location")).toBeNull();
    expect(await response.text()).toBe("sample");
    const view = projectView(
      r,
      { owner: false, staff: false, lead: false, finance: false },
      [],
    );
    expect(view.media).toEqual(r.gallery!.view);
    expect(JSON.stringify(view)).not.toContain("a".repeat(64));
    r.project!.members = [];
    expect((await run()).status).toBe(404);
    ctx.role = "owner";
    ctx.aal = "aal2";
    ctx.isAdmin = true;
    expect((await run("example", true)).headers.get("Content-Type")).toBe(
      "image/jpeg",
    );
    r.shared = 1;
    expect((await run()).status).toBe(404);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
it("provides bilingual prospective repair and cancellation terms", () => {
  const dict = JSON.parse(readFileSync("src/i18n/ar.json", "utf8"));
  for (const [policy, title] of [
    [CUSTOMER_TERMS, "18. INSPECTIONS"],
    [REFUND_POLICY, "REPAIRS AND SITE VISITS"],
  ]) {
    expect(policy).toContain(title);
    const addition = policy
      .slice(policy.indexOf(title))
      .split("WHAT THE GUARANTEE")[0]
      .trim();
    expect(addition).toContain("16 December 2026");
    for (const line of addition.split(/\n+/))
      expect(dict[line]).toMatch(/[\u0600-\u06ff]/);
  }
});
