import { z } from "zod";
import { staffRole, type Context } from "./auth.js";
import { getOrder } from "./orders.js";
import { id, HttpError } from "./policy.js";
import { check } from "./runtime.js";

const score = z.number().int().min(1).max(5);
async function eligibleOrder(ctx: Context, orderId: string) {
  const order = await getOrder(ctx, orderId);
  if (order.client_id !== ctx.user.id) throw new HttpError(403, "Only the client can leave feedback");
  if (order.status !== "completed" || order.payment_status !== "paid")
    throw new HttpError(409, "Feedback is available for completed, paid orders");
  return order;
}

export async function orderFeedback(ctx: Context, orderId: string) {
  await eligibleOrder(ctx, orderId);
  return check(await ctx.db.from("order_feedback").select("stars,created_at")
    .eq("order_id", orderId).maybeSingle());
}

export async function submitOrderFeedback(ctx: Context, body: unknown) {
  const input = z.object({
    order_id: id,
    stars: score,
    clarity: score.nullable(),
    communication: score.nullable(),
    delivery: score.nullable(),
    comment: z.string().trim().max(4000),
    allow_testimonial: z.boolean(),
  }).strict().parse(body);
  const order = await eligibleOrder(ctx, input.order_id);
  const result = await ctx.db.rpc("submit_order_feedback", {
    p_order: order.id, p_client: ctx.user.id, p_stars: input.stars,
    p_clarity: input.clarity, p_communication: input.communication, p_delivery: input.delivery,
    p_comment: input.comment, p_allow_testimonial: input.allow_testimonial,
  });
  if (result.error?.code === "P0001") throw new HttpError(409, result.error.message);
  const row = check(result) as { stars: number; created_at: string };
  return { stars: row.stars, created_at: row.created_at };
}

export async function feedbackAdmin(ctx: Context) {
  staffRole(ctx, ["owner", "admin"]);
  return check(await ctx.db.from("order_feedback").select(
    "order_id,stars,clarity,communication,delivery,comment,allow_testimonial,created_at,client_orders!inner(reference,client_name)",
  ).order("created_at", { ascending: false }).limit(100));
}
