import { z } from "zod";
import type { Context } from "./auth.js";
import { staffRole } from "./auth.js";
import { check } from "./runtime.js";
import { allRows } from "./pagination.js";
import { HttpError, id, sha256, text } from "./policy.js";
import { appOrigin } from "./environment.js";
import type { Order, OrderEvent, ProjectPlan, ProjectStep } from "../src/commerce/types.js";

const step = z.object({
  title: text(100).regex(/^[^\r\n]+$/),
  due: z.iso.date(),
});
export const schedule = z.array(step).min(1).max(24).refine(
  rows => rows.every((row, i) => !i || row.due >= rows[i - 1].due),
  "Put checkpoints in date order",
);
const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("plan"), steps: schedule }),
  z.object({ action: z.literal("reach"), note: text(4000), files: z.array(id).max(10) }),
]);
export const checkpointRequest = z.object({ order_id: id, revision: id.nullable(), change });

export function projectOrder(o: Order) {
  return o.item_snapshot.kind === "service" && !o.item_snapshot.booking_required &&
    o.payment_status === "paid" && ["in_progress", "client_review", "completed"].includes(o.status);
}

// Every writer starting from the same revision gets the same primary key.
// The immutable order history accepts just one successor, even across Workers.
export function revisionId(orderId: string, previous: string | null) {
  const hash = sha256("project-plan/" + orderId + "/" + (previous || "initial"));
  return [hash.slice(0,8), hash.slice(8,12), "4"+hash.slice(13,16), "8"+hash.slice(17,20), hash.slice(20,32)].join("-");
}

export function readPlan(events: OrderEvent[]): ProjectPlan {
  const completed: ProjectStep[] = [];
  let remaining: ProjectStep[] = [];
  let revision: string | null = null;
  for (const e of events) {
    if (e.kind === "project_plan") {
      remaining = schedule.parse(JSON.parse(e.outcome));
    } else if (e.kind === "checkpoint") {
      const next = remaining.shift();
      if (!next) throw new HttpError(409, "The project timeline needs review.");
      completed.push({ ...next, eventId: e.id, reached: e.created_at, note: e.detail,
        files: z.array(id).parse(JSON.parse(e.outcome)) });
    } else continue;
    revision = e.id;
  }
  return { revision, completed, remaining };
}

export async function publishCheckpoint(ctx: Context, order: Order, request: z.infer<typeof checkpointRequest>) {
  staffRole(ctx, ["owner", "admin", "engineer"]);
  if (!projectOrder(order) || order.status === "completed" || order.id !== request.order_id)
    throw new HttpError(409, "Open a paid, active project to edit checkpoints.");
  const events = await allRows((from, to) => ctx.db.from("order_events").select("*")
    .eq("order_id", order.id).in("kind", ["project_plan", "checkpoint"])
    .order("created_at").order("id").range(from, to));
  const plan = readPlan(events);
  if (plan.revision !== request.revision)
    throw new HttpError(409, "Another update was published. Reload this project to see it.");
  const entry = {
    id: revisionId(order.id, plan.revision), order_id: order.id, actor_id: ctx.user.id,
  };
  const edit = request.change;
  if (edit.action === "plan") {
    const last = plan.completed.at(-1);
    if (last && edit.steps[0].due < last.due)
      throw new HttpError(400, "Upcoming dates must follow completed checkpoints.");
    check(await ctx.db.from("order_events").insert({
      ...entry, kind: "project_plan", title: plan.revision ? "Timeline revised" : "Timeline published",
      detail: edit.steps.map(s => s.due + " · " + s.title).join("\n"), outcome: JSON.stringify(edit.steps),
    }));
  } else {
    const next = plan.remaining[0];
    if (!next) throw new HttpError(409, "Plan the next checkpoint first.");
    if (edit.files.length) {
      const files = check(await ctx.db.from("project_files").select("id")
        .eq("order_id", order.id).eq("status", "approved").in("id", edit.files));
      if (files.length !== edit.files.length)
        throw new HttpError(409, "Choose released files from this project.");
    }
    check(await ctx.db.from("order_events").insert({
      ...entry, kind: "checkpoint", title: next.title, detail: edit.note, outcome: JSON.stringify(edit.files),
    }));
  }
  return { ok: true };
}

export function checkpointEmail(order: Pick<Order, "id" | "reference">, title: string) {
  return {
    from: "Shoaib Mustafa <shoaib@capistortechnologies.com>",
    subject: order.reference + " · " + title,
    text: [
      "Hi,", "We’ve reached the “" + title + "” checkpoint for your project " + order.reference + ".",
      "Sign in to see the update and any shared files. You can reply in the project conversation.",
      appOrigin() + "/portal/orders/" + order.id, "Best,\nShoaib Mustafa\nCapistor Technologies",
    ].join("\n\n"),
  };
}
