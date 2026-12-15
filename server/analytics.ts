import { createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { staffRole, type Context } from "./auth.js";
import { check, env, type database } from "./runtime.js";
import { HttpError, id } from "./policy.js";
import {sourceCategories} from "../src/commerce/attribution.js";
import { analyticsPath } from "../src/commerce/analyticsPaths.js";
import { articles } from "../src/commerce/articles.js";
import { printSlug } from "../src/commerce/printModel.js";
import { prototypeSlug } from "../src/commerce/prototype.js";

type Database = ReturnType<typeof database>;
const event = z.object({
  consent: z.literal(true),
  anonymous_id: id,
  event_id: id.optional(),
  event_type: z.enum(["visit", "product_view", "product_click", "checkout_start", "checkout_details",
    "checkout_abandoned", "policy_view", "login", "document_load", "route_transition"]),
  path: z.string().max(155),
  // Old clients may still send identifying metadata. Only the enum values below are retained.
  metadata: z.object({ search_source: z.enum(sourceCategories).optional() }).optional(),
  elapsed_ms: z.number().int().min(1).max(120_000).optional(),
  ttfb_ms: z.number().int().min(1).max(120_000).optional(),
});
const checkoutEvents = new Set(["checkout_start", "checkout_details", "checkout_abandoned"]);
const ignored = { ok: true, recorded: false };

async function validPage(db: Database, page: NonNullable<ReturnType<typeof analyticsPath>>) {
  // The public calculator has a private backing SKU, unlike catalogue services.
  if (!page.section || (page.section === "services" && page.slug === printSlug)) return true;
  if (page.section === "work") return ["race-timing-pcb", "smart-cube-ble"].includes(page.slug);
  if (page.section === "journal") return articles.some(article => article.slug === page.slug);
  if (page.section === "blog") {
    return Boolean(check(await db.from("blog_posts").select("id")
      .eq("slug", page.slug).eq("is_published", true).maybeSingle()));
  }
  const slug = page.slug === prototypeSlug && page.section !== "shop" ? "custom-pcb-design" : page.slug;
  const query = db.from("shop_items").select("id").eq("published", true).eq("slug", slug);
  if (page.section !== "checkout") query.eq("kind", page.section === "shop" ? "digital" : "service");
  return Boolean(check(await query.maybeSingle()));
}

export async function recordWebAnalytics(db: Database, raw: Buffer, ip: string | string[] | undefined, userAgent = "") {
  if (/bot(?:\b|[0-9])|crawler|spider|headlesschrome|lighthouse|pagespeed|facebookexternalhit|slurp|preview\b/i.test(userAgent)) return ignored;
  if (raw.length > 2048) throw new HttpError(413, "Analytics event is too large");
  let parsed: unknown;
  try { parsed = JSON.parse(raw.toString()); }
  catch { throw new HttpError(400, "Invalid JSON"); }
  const data = event.parse(parsed);
  if (data.event_type === "login") return ignored;
  const page = analyticsPath(data.path, checkoutEvents.has(data.event_type));
  if (!page) return ignored;

  // Cloudflare supplies this header. The rolling bucket is for rate limiting only.
  // Never attach it to an analytics event or store the address itself.
  const window = Math.floor(Date.now() / 900_000);
  const bucket = createHmac("sha256", env("SUPABASE_SERVICE_ROLE_KEY"))
    .update("site-analytics:" + String(window) + ":" + (typeof ip === "string" ? ip : data.anonymous_id)).digest("hex");
  const allowed = check(await db.rpc("consume_api_limit", {
    p_key: "site-analytics:" + bucket, p_limit: 240, p_seconds: 900,
  }));
  if (!allowed) throw new HttpError(429, "Analytics rate limit reached");
  if (!await validPage(db, page)) return ignored;

  const isDocument = data.event_type === "document_load";
  const timed = isDocument || data.event_type === "route_transition";
  if (timed && !data.elapsed_ms) return ignored;
  if (data.ttfb_ms && isDocument && data.elapsed_ms && data.ttfb_ms > data.elapsed_ms) return ignored;
  check(await db.from("website_events").upsert({
    event_id: data.event_id ?? randomUUID(),
    browser_id: data.anonymous_id,
    event_type: data.event_type,
    page: page.pathname,
    language: page.lang,
    search_source: data.metadata?.search_source ?? null,
    elapsed_ms: timed ? data.elapsed_ms : null,
    ttfb_ms: isDocument ? data.ttfb_ms ?? null : null,
  }, { onConflict: "event_id", ignoreDuplicates: true }));
  return { ok: true, recorded: true };
}

export async function analyticsOverview(ctx: Context) {
  staffRole(ctx, ["owner", "admin"]);
  return check(await ctx.db.rpc("website_analytics_overview"));
}

export async function purgeWebsiteObservations(db: Database) {
  check(await db.rpc("purge_website_observations"));
}
