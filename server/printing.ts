import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { type Context, staffRole } from "./auth.js";
import { HttpError, sha256, id, orderSchema } from "./policy.js";
import { check } from "./runtime.js";
import { allRows } from "./pagination.js";
import {
  measure,
  quote,
  printer,
  buildSize,
  goldPackAED,
  printSlug,
  limits,
  labels,
  dubaiTime,
  type PrintJob,
  type Run,
  type PrintDesk,
  type Calendar,
  type Spec,
} from "../src/commerce/printModel.js";
type DB = Context["db"];
export const bucket = "print-jobs-private";
const itemId = "e2694a1f-ae03-47d8-9d20-f44ee2a88774";
const colour = z.literal("Gold");
const selection = z.object({
  qty: z.number().int().min(1).max(limits.copies),
  material: z.literal("PETG"),
  layer: z.union([z.literal(0.12), z.literal(0.2), z.literal(0.28)]),
  infill: z.union([
    z.literal(15),
    z.literal(25),
    z.literal(50),
    z.literal(100),
  ]),
  colours: z.tuple([colour]),
});
const metric = z.number().finite().min(0).max(1e9);
const shape = z.object({
  mm: z
    .array(z.number().min(0.4))
    .length(3)
    .refine((mm) => mm.every((d, i) => d <= buildSize[i] + 0.001)),
  surface: metric,
  support: metric,
  capArea: metric,
  volume: metric,
});
const many = <T extends z.ZodType>(entry: T) =>
  z.array(entry).min(1).max(limits.parts);
const manifest = z.object({
  parts: many(
    selection.extend({ length: z.number().int().min(284).max(5000084) }),
  ),
  expected: z.number().int().positive(),
  readyDay: z.string().length(10),
  key: id,
  customer: orderSchema.omit({
    brief: true,
    item_id: true,
    request_key: true,
    marketing_phone_consent: true,
    accept_license: true,
  }),
});
type State = Omit<PrintDesk, "orders"> & {
  holds: {
    id: string;
    until: number;
    end: number;
    stock: Record<string, number>;
  }[];
};
async function current(db: DB) {
  const store = db.storage.from(bucket);
  const [last] = check(
    await store.list("state", {
      limit: 1,
      sortBy: { column: "name", order: "desc" },
    }),
  );
  if (!last) throw new HttpError(503, "Print settings unavailable.");
  const state = JSON.parse(
    await check(await store.download("state/" + last.name)).text(),
  ) as State;
  if (Number.parseInt(last.name) !== state.version)
    throw new HttpError(503, "Printer schedule unavailable.");
  const records = await allRows((from, to) =>
    db
      .from("client_orders")
      .select("id,reference,status,payment_status,item_snapshot")
      .eq("item_id", itemId)
      .order("id")
      .range(from, to),
  );
  const orders: Run[] = records.map((r) => ({
    id: r.id,
    reference: r.reference,
    status: r.status,
    payment_status: r.payment_status,
    job: r.item_snapshot.print,
  }));
  const now = Date.now();
  const map = new Map(orders.map((o) => [o.id, o]));
  const expiredPending = orders
    .filter((o) => o.payment_status === "pending" && o.job.until <= now)
    .map((o) => o.id);
  const settledExpiry = new Set<string>();
  if (expiredPending.length) {
    const attempts = await allRows((from, to) =>
      db
        .from("payment_attempts")
        .select("order_id,state")
        .in("order_id", expiredPending.slice(0, 80))
        .order("id")
        .range(from, to),
    );
    for (const id of expiredPending.slice(0, 80)) {
      const rows = attempts.filter((a) => a.order_id === id);
      if (
        rows.length &&
        rows.every((a) => a.state === "expired" || a.state === "failed")
      )
        settledExpiry.add(id);
    }
  }
  // Only release a pending slot on confirmed expiry or failure.
  state.holds = state.holds.filter((h) => {
    const order = map.get(h.id);
    if (settledExpiry.has(h.id)) return false;
    return order
      ? order.payment_status !== "unpaid" ||
          (order.status !== "cancelled" && h.until > now)
      : h.until > now;
  });
  const calendar: Calendar = {
    busyUntil: 0,
    blocked: state.blocked,
    stock: { ...state.stock },
  };
  for (const h of state.holds) {
    const o = map.get(h.id);
    if (!o || !["cancelled", "completed"].includes(o.status))
      calendar.busyUntil = Math.max(calendar.busyUntil, h.end);
    for (const [k, v] of Object.entries(h.stock))
      calendar.stock[k] = Math.max(0, (calendar.stock[k] || 0) - v);
  }
  return { state, orders, calendar };
}
async function save(db: DB, state: State) {
  const version = state.version + 1;
  // Immutable object names serialize staff edits and simultaneous reservations.
  const { error } = await db.storage
    .from(bucket)
    .upload(
      "state/" + String(version).padStart(10, "0") + ".json",
      Buffer.from(JSON.stringify({ ...state, version })),
      { contentType: "application/json", upsert: false },
    );
  if (error)
    throw new HttpError(
      409,
      "Schedule or stock changed. Refresh and try again.",
    );
}
async function limit(db: DB, key: string, count: number, seconds: number) {
  if (
    !check(
      await db.rpc("consume_api_limit", {
        p_key: key,
        p_limit: count,
        p_seconds: seconds,
      }),
    )
  )
    throw new HttpError(429, "Please wait before trying again.");
}
function calculate(parts: Spec[], calendar: Calendar) {
  try {
    return quote(parts, calendar, Date.now());
  } catch {
    throw new HttpError(
      422,
      "Check the MK3S print size, quantity and available hours.",
    );
  }
}
export async function printEstimate(db: DB, raw: Buffer, ip: string) {
  if (raw.length > 12000) throw new HttpError(413, "Quote request too large.");
  await limit(db, "print-preview:" + sha256(ip), 100, 60);
  const specs = many(selection.extend({ shape })).parse(
    JSON.parse(raw.toString()),
  );
  const { calendar, state } = await current(db);
  return { quote: calculate(specs, calendar), enabled: state.enabled };
}
export async function printOrder(ctx: Context, raw: Buffer) {
  const { db, user } = ctx;
  await limit(db, "print:" + user.id, 8, 3600);
  if (raw.length < 4 || raw.readUInt32LE(0) > 24000)
    throw new HttpError(400, "Invalid order data.");
  let pos = raw.readUInt32LE(0) + 4;
  const m = manifest.parse(JSON.parse(raw.subarray(4, pos).toString()));
  const prev = check(
    await db
      .from("client_orders")
      .select("id,item_id")
      .eq("client_id", user.id)
      .eq("request_key", m.key)
      .maybeSingle(),
  );
  if (prev?.item_id === itemId) return { id: prev.id };
  if (prev) throw new HttpError(409, "Choose a new order.");
  if (m.parts.reduce((count, p) => count + (p.length - 84) / 50, 0) > 100000)
    throw new HttpError(413, "Simplify the model.");
  const parts: Spec[] = [],
    buffers: Buffer[] = [];
  for (const { length, ...part } of m.parts) {
    const bytes = raw.subarray(pos, pos + length);
    pos += length;
    if (bytes.length !== length) throw new HttpError(422, "Incomplete model.");
    try {
      parts.push({ ...part, shape: measure(bytes) });
    } catch {
      throw new HttpError(
        422,
        "A model did not pass the server geometry checks.",
      );
    }
    buffers.push(bytes);
  }
  if (pos !== raw.length) throw new HttpError(422, "Unexpected model data.");
  const [{ calendar, state }, itemResult, settingsResult] = await Promise.all([
    current(db),
    db.from("shop_items").select("*").eq("id", itemId).single(),
    db.from("business_settings").select("*").eq("id", true).single(),
  ]);
  const item = check(itemResult),
    settings = check(settingsResult);
  if (
    !state.enabled ||
    !settings.stripe_enabled ||
    !settings.legal_approved ||
    !settings.terms ||
    !settings.privacy ||
    !settings.refund_policy ||
    item.slug !== printSlug ||
    item.currency !== "AED" ||
    item.kind !== "service" ||
    item.tax_mode !== "none" ||
    item.tax_bps ||
    item.agreement_required ||
    item.requires_quote ||
    item.booking_required ||
    item.published
  )
    throw new HttpError(409, "Printing checkout is paused.");
  const q = calculate(parts, calendar);
  if (
    q.total !== m.expected ||
    new Date(q.ready + 14400000).toISOString().slice(0, 10) !== m.readyDay
  )
    throw new HttpError(
      409,
      "The price or collection day has changed. Refresh your estimate before ordering.",
    );
  const orderId = randomUUID();
  const until = Date.now() + 3600000;
  const job: PrintJob = {
    printer,
    version: 1,
    quote: q,
    until,
    files: buffers.map((b) => createHash("sha256").update(b).digest("hex")),
  };
  const ref =
    "CAP-" + randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
  const scope = [
    "Dubai pickup · " + dubaiTime(q.ready) + " estimated",
    printer + " · Gold PETG · all dimensions in mm",
    ...q.lines.map(
      (p, i) =>
        "Part " +
        (i + 1) +
        " × " +
        p.qty +
        " · " +
        labels(p) +
        " · " +
        p.shape.mm.map((x) => x.toFixed(2)).join(" × ") +
        " · " +
        p.layer +
        " mm · " +
        p.infill +
        "% infill",
    ),
    ...q.supplies.map(
      (r) =>
        r.key +
        " · " +
        r.packs +
        " new 1 kg rolls · " +
        r.stock +
        " g from stock",
    ),
  ].join("\n");
  const order = {
    ...m.customer,
    id: orderId,
    reference: ref,
    client_id: user.id,
    client_email: user.email,
    item_id: item.id,
    item_snapshot: {
      ...item,
      title: "3D printing · " + printer,
      scope,
      print: job,
      price_minor: q.total,
      checkout_enabled: true,
      delivery_days: Math.ceil((q.ready - Date.now()) / 86400000),
      delivery_day_type: "calendar",
    },
    brief: scope,
    marketing_phone_consent: false,
    request_key: m.key,
    total_minor: q.total,
    currency: "AED",
    status: "awaiting_payment",
    accepted_terms:
      settings.terms +
      "\n\nREFUND POLICY\n" +
      settings.refund_policy +
      "\n\n" +
      scope,
    accepted_license: "",
    terms_sha256: sha256(settings.terms),
    privacy_sha256: sha256(settings.privacy),
    refund_sha256: sha256(settings.refund_policy),
  };
  state.holds.push({
    id: orderId,
    end: q.end,
    until,
    stock: Object.fromEntries(q.supplies.map((r) => [r.key, r.stock])),
  });
  await save(db, state);
  const store = db.storage.from(bucket);
  const paths = buffers.map((_, i) => "models/" + orderId + "/" + i + ".stl");
  const uploaded = await Promise.allSettled(
    buffers.map((b, i) =>
      store.upload(paths[i], b, {
        contentType: "application/octet-stream",
        upsert: false,
      }),
    ),
  );
  if (uploaded.some((r) => r.status === "rejected" || r.value.error)) {
    await store.remove(paths);
    throw new HttpError(
      503,
      "Could not store all models. No payment was taken.",
    );
  }
  const saved = check(
    await db.rpc("create_order_bundle", {
      p_order: order,
      p_documents: [],
      p_files: [],
    }),
  );
  if (saved !== orderId) await store.remove(paths);
  return { id: saved };
}
export async function printAdmin(ctx: Context, body: unknown) {
  staffRole(ctx, ["owner", "admin"]);
  const input = z
    .discriminatedUnion("action", [
      z.object({ action: z.literal("view") }),
      z.object({
        action: z.literal("download"),
        id,
        index: z.number().int().min(0).max(7),
      }),
      z.object({
        action: z.literal("settings"),
        version: z.number().int(),
        blocked: z.array(z.iso.date()).max(180),
        enabled: z.boolean(),
      }),
      z.object({
        action: z.literal("stock"),
        version: z.number().int(),
        material: z.literal("PETG"),
        colour,
        grams: z.number().int().min(0).max(100000),
        used: z.number().int().min(0).max(100000),
        order: z.string().max(30),
      }),
    ])
    .parse(body);
  const { state, orders, calendar } = await current(ctx.db);
  if (input.action === "download") {
    const o = orders.find((o) => o.id === input.id);
    if (o?.payment_status !== "paid" || !o.job.files[input.index])
      throw new HttpError(403, "Paid model required.");
    return {
      url: check(
        await ctx.db.storage
          .from(bucket)
          .createSignedUrl("models/" + o.id + "/" + input.index + ".stl", 90, {
            download: o.reference + "-" + (input.index + 1) + ".stl",
          }),
      ).signedUrl,
    };
  }
  if (input.action !== "view") {
    if (input.version !== state.version)
      throw new HttpError(409, "Refresh to load the latest changes.");
    if (input.action === "settings") {
      state.enabled = input.enabled;
      state.blocked = input.blocked;
    } else {
      const key = input.material + " " + input.colour;
      if (
        input.order &&
        !orders.some(
          (o) =>
            o.reference === input.order &&
            o.payment_status === "paid" &&
            o.job.quote.supplies.some((s) => s.key === key),
        )
      )
        throw new HttpError(
          409,
          "Choose a paid order that uses this material and colour.",
        );
      state.stock[key] =
        (state.stock[key] || 0) - (calendar.stock[key] || 0) + input.grams;
      state.log.unshift({
        key,
        grams: input.grams,
        used: input.used,
        at: Date.now(),
        order: input.order,
      });
    }
    await save(ctx.db, state);
    return { ok: true };
  }
  return {
    orders,
    sourcing:
      "Machine 3D · Spark · Quick delivery and bulk orders. Gold PETG AED " +
      goldPackAED +
      "/kg. Translucent PETG AED 120/kg for reference only. Confirm stock and delivery when ordering.",
    stock: calendar.stock,
    blocked: state.blocked,
    version: state.version,
    enabled: state.enabled,
    log: state.log.slice(0, 40),
  };
}
