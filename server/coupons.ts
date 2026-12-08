import { z } from "zod";
import { staffRole, type Context } from "./auth.js";
import { agreementsReady, getOrder } from "./orders.js";
import { HttpError, id, readyForPayment } from "./policy.js";
import { check } from "./runtime.js";

export const couponCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/);
const limit = z.number().int().min(1).max(100000).nullable();
const createSchema = z.object({
  code: couponCode,
  kind: z.enum(["percent", "fixed_usd"]),
  value: z.number().int().min(1).max(100000000),
  starts_at: z.string().datetime().nullable(),
  ends_at: z.string().datetime().nullable(),
  total_limit: limit,
  per_customer_limit: limit,
  minimum_minor: z.number().int().min(0).max(100000000),
  item_id: id.nullable(),
  customer_email: z.string().trim().toLowerCase().email().max(254).nullable(),
}).strict();

export function couponFailure(error: { code?: string; message: string }): never {
  if (error.code === "P0001") throw new HttpError(409, error.message);
  if (error.code === "42P01" || error.code === "PGRST202")
    throw new HttpError(503, "Promotion codes are temporarily unavailable");
  throw new HttpError(503, "Could not check this promotion code. Try again.");
}

export async function previewCoupon(ctx: Context, body: unknown) {
  const { order_id, code } = z.object({ order_id: id, code: couponCode }).strict().parse(body);
  const order = await getOrder(ctx, order_id);
  if (order.client_id !== ctx.user.id || !ctx.user.email_confirmed_at)
    throw new HttpError(403, "Sign in with the verified account for this order");
  readyForPayment(order, await agreementsReady(ctx, order_id));
  const allowed = check(await ctx.db.rpc("consume_api_limit", {
    p_key: "coupon:" + ctx.user.id, p_limit: 20, p_seconds: 600,
  }));
  if (!allowed) throw new HttpError(429, "Too many code checks. Please try again later.");
  const result = await ctx.db.rpc("checkout_coupon_quote", {
    p_order: order.id, p_client: ctx.user.id, p_email: ctx.user.email, p_code: code,
  }).single();
  if (result.error) couponFailure(result.error);
  const quote = result.data as { subtotal_minor: number; discount_minor: number; total_minor: number };
  return { code, currency: order.currency, ...{
    subtotal_minor: quote.subtotal_minor,
    discount_minor: quote.discount_minor,
    total_minor: quote.total_minor,
  } };
}

export async function couponAdmin(ctx: Context) {
  staffRole(ctx, ["owner", "admin"]);
  const [coupons, attempts, items] = await Promise.all([
    ctx.db.from("checkout_coupons").select("*").order("created_at", { ascending: false }).limit(200),
    ctx.db.from("payment_attempts")
      .select("id,coupon_id,order_id,state,created_at,discount_minor,total_minor,currency,client_orders!inner(reference,client_id,client_name)")
      .not("coupon_id", "is", null).order("created_at", { ascending: false }).limit(100),
    ctx.db.from("shop_items").select("id,title").eq("published", true).order("title").limit(100),
  ]);
  return { coupons: check(coupons), recentAttempts: check(attempts), items: check(items) };
}

export async function saveCoupon(ctx: Context, body: unknown) {
  staffRole(ctx, ["owner", "admin"]);
  if (body && typeof body === "object" && "id" in body) {
    const input = z.object({ id, enabled: z.boolean() }).strict().parse(body);
    check(await ctx.db.from("checkout_coupons").update({ enabled: input.enabled }).eq("id", input.id).select("id").single());
  } else {
    const input = createSchema.parse(body);
    if (input.kind === "percent" && input.value >= 100)
      throw new HttpError(400, "Enter a percentage between 1 and 99");
    if (input.starts_at && input.ends_at && Date.parse(input.ends_at) <= Date.parse(input.starts_at))
      throw new HttpError(400, "End time must be after the start time");
    const result = await ctx.db.from("checkout_coupons").insert({ ...input, created_by: ctx.user.id });
    if (result.error?.code === "23505") throw new HttpError(409, "That promotion code already exists");
    check(result);
  }
  return { ok: true };
}
