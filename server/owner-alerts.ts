import { projectEmail } from "./project-alerts.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { OWNER_EMAIL } from "./owner.js";
import { connectZoho, sendZoho } from "./zoho.js";
import { check, type database } from "./runtime.js";
import { allRows } from "./pagination.js";
import { analyticsPath } from "../src/commerce/analyticsPaths.js";
import { sourceCategories } from "../src/commerce/attribution.js";

type DB = ReturnType<typeof database>;
type Visit = {
  browser_id: string;
  page: string;
  search_source: string | null;
  language: string;
  created_at: string;
};
const windowMs = 30 * 60_000;
const origin = "https://capistortechnologies.com/admin/commerce?section=";
const format = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dubai",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const names: Record<string, string> = {
  "3d-printing": "3D printing",
  "custom-pcb-design": "Custom PCB design",
  "pcb-pre-order-review": "PCB pre-order review",
  "pcb-manufacturing-handoff": "PCB manufacturing handoff",
  "hardware-idea-review": "Hardware idea review",
  "electronics-prototype-development": "Electronics prototype development",
  "engineering-consultation": "Engineering consultation",
  "hourly-engineering": "Hourly engineering",
  "prototype-enclosure-design": "Prototype enclosure design",
};
function label(path: string) {
  if (path === "/") return "Homepage";
  if (path === "/services") return "Services overview";
  const slug = path.split("/").pop()!;
  if (path.startsWith("/services/") && Object.hasOwn(names, slug))
    return names[slug];
  return path.replace(/^\//, "").replaceAll("/", " / ").replaceAll("-", " ");
}

// Read the preceding half hour too, so a refresh across a cron boundary
// doesn't count as a new arrival. Browser keys never enter email or state.
export function activityEmail(
  visits: Visit[],
  signups: number[],
  from: number,
  until: number,
) {
  const seen = new Map<string, number>();
  let arrivals = 0,
    services = 0;
  const lines: string[] = [];
  for (const visit of visits) {
    const at = Date.parse(visit.created_at);
    const page = analyticsPath(visit.page);
    if (!page || !Number.isFinite(at) || at >= until) continue;
    const service = page.section === "services";
    const key = visit.browser_id;
    const serviceKey = key + ":" + page.pathname;
    const arrival = at - (seen.get(key) ?? -Infinity) >= windowMs;
    const view =
      service && at - (seen.get(serviceKey) ?? -Infinity) >= windowMs;
    seen.set(key, at);
    if (service) seen.set(serviceKey, at);
    if (at < from || (!view && !arrival)) continue;
    if (arrival) arrivals++;
    if (view) services++;
    const source = sourceCategories.find((s) => s === visit.search_source);
    const context = [
      visit.language === "ar" ? "Arabic" : "English",
      source?.replaceAll("_", " "),
    ].filter(Boolean);
    const kind = arrival
      ? view
        ? "Arrived on service"
        : "New visit"
      : "Service viewed";
    if (lines.length < 20)
      lines.push(
        format.format(at) +
          "  ·  " +
          kind +
          "  ·  " +
          label(page.pathname) +
          "  ·  " +
          context.join(" / "),
      );
  }
  const count = (n: number, noun: string) =>
    n + " " + noun + (n === 1 ? "" : "s");
  const totals = [
    signups.length && count(signups.length, "new account"),
    arrivals && count(arrivals, "visit"),
    services && count(services, "service view"),
  ].filter(Boolean);
  if (!totals.length) return null;
  const text = [
    "Capistor activity",
    format.format(from) + " – " + format.format(until) + " Dubai time",
  ];
  if (signups.length) {
    text.push(
      "",
      count(signups.length, "new verified account"),
      ...signups
        .slice(0, 10)
        .map((t) => format.format(t) + "  ·  Account verified"),
    );
  }
  if (lines.length) {
    text.push("", "Public website", ...lines);
    if (lines.length === 20) text.push("Showing the first 20 entries.");
    text.push("", "Open site analytics", origin + "site%20analytics");
  }
  return {
    to: [OWNER_EMAIL],
    subject: "Capistor · " + totals.join(" · "),
    text: text.join("\n"),
  };
}

// Customer profiles are created at checkout, so use Auth for both email
// verification and first-time Google sign-in. Discard all identity details.
async function verifiedSignups(
  db: DB,
  since: number,
  from: number,
  until: number,
  staff: Set<string>,
) {
  const found = new Map<string, number>();
  for (let page = 1; ; page++) {
    const result = await db.auth.admin.listUsers({ page, perPage: 500 });
    if (result.error) throw new Error("Could not check verified accounts");
    const { users, nextPage } = result.data;
    for (const user of users) {
      if (
        user.invited_at ||
        user.is_anonymous ||
        staff.has(user.id) ||
        !user.email_confirmed_at
      )
        continue;
      const at = Date.parse(user.email_confirmed_at);
      if (Date.parse(user.created_at) >= since && at >= from && at < until)
        found.set(user.id, at);
    }
    if (!nextPage && users.length < 500) break;
  }
  return [...found.values()].sort((a, b) => a - b);
}

const stateSchema = z.object({
  since: z.number().int().positive(),
  through: z.number().int().positive(),
  sentAt: z.number().int().optional(),
  pending: z
    .object({ id: z.uuid(), until: z.number().int().positive() })
    .optional(),
});

// One private checkpoint, no customer data. Persist a stable message ID
// and retry the same closed interval if Zoho is temporarily unavailable.
export async function notifyOwner(db: DB, scheduled: number, projects = false) {
  if (
    process.env.DEPLOYMENT_ENV !== "production" ||
    process.env.STRIPE_MODE !== "live"
  )
    return;
  if (
    !check(
      await db.rpc("consume_api_limit", {
        p_key: projects ? "owner-alerts:projects" : "owner-alerts:dispatch",
        p_limit: 1,
        p_seconds: 300,
      }),
    )
  )
    return;
  const store = db.storage.from("owner-alerts-private");
  const file = projects ? "projects.json" : "activity.json";
  const state = stateSchema.parse(
    JSON.parse(await check(await store.download(file)).text()),
  );
  const { since, through: from } = state;
  // Leave a short margin for transactions still committing at the boundary.
  const until = state.pending?.until ?? scheduled - 15_000;
  if (until <= from || since > from) return;
  const staff = await allRows((a, b) =>
    db
      .from("staff_members")
      .select("user_id,role,email,active")
      .order("user_id")
      .range(a, b),
  );
  if (
    !staff.some(
      (s) => s.active && s.role === "owner" && s.email === OWNER_EMAIL,
    )
  )
    return;
  const message = projects
    ? await projectEmail(db, from, until)
    : await (async () => {
        const [signups, visits] = await Promise.all([
          verifiedSignups(
            db,
            since,
            from,
            until,
            new Set(staff.map((s) => s.user_id)),
          ),
          allRows<Visit>((a, b) =>
            db
              .from("website_events")
              .select("browser_id,page,language,search_source,created_at")
              .eq("event_type", "visit")
              .gte("created_at", new Date(from - windowMs).toISOString())
              .lt("created_at", new Date(until).toISOString())
              .order("created_at")
              .order("event_id")
              .range(a, b),
          ),
        ]);
        return activityEmail(visits, signups, from, until);
      })();
  const save = async (value: z.infer<typeof stateSchema>) => {
    check(
      await store.update(file, Buffer.from(JSON.stringify(value)), {
        contentType: "application/json",
        cacheControl: "0",
      }),
    );
  };
  if (message) {
    const pending = state.pending ?? { id: randomUUID(), until };
    if (!state.pending) await save({ ...state, pending });
    await sendZoho(pending.id, message);
  } else if (!projects && from === since) {
    // Check SMTP on initial activation without manufacturing a visitor or sending a test.
    const mailer = await connectZoho();
    await mailer.close();
  }
  await save({
    since,
    through: until,
    sentAt: message ? Date.now() : state.sentAt,
  });
}
