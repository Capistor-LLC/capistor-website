import { z } from "zod";
import { type database } from "./runtime.js";
import { allRows, rowsForIds } from "./pagination.js";
import { bucket, read } from "./event-ledger.js";
import { stamp } from "../src/commerce/eventVisitModel.js";
import { OWNER_EMAIL } from "./owner.js";

type DB = ReturnType<typeof database>;
const day = 86400000;
const admin = "https://capistortechnologies.com/admin/commerce?section=";
const labels: Record<string, string> = {
  transfer: "Bank transfer reported",
  "verify-bank": "Transfer verified",
  "apply-reserve": "Reserve applied",
  charge: "Agreed service posted",
  unmatched: "Transfer needs review",
  request: "Visit requested",
  suggest: "Time suggested",
  dismiss: "Suggestion reviewed",
  Seen: "Request seen",
  Accepted: "Visit accepted",
  Declined: "Visit declined",
  Completed: "Visit completed",
  ETA: "Arrival time updated",
  cancel: "Visit cancelled",
  scope: "Scope changed",
  work: "Work log changed",
  grant: "Access granted or updated",
  revoke: "Access revoked",
  update: "Project update",
  part: "Inventory changed",
  rates: "Future terms changed",
};
const orderLabels: Record<string, string> = {
  project_plan: "Timeline changed",
  checkpoint: "Checkpoint reached",
  checkpoint_feedback: "Checkpoint feedback",
  message: "Project message",
  project_meeting: "Meeting changed",
  update: "Project update",
  appointment: "Appointment changed",
};
export function projectCounts(from: number, until: number) {
  const counts = new Map<string, number>();
  function add(label: string) {
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  function inWindow(t: number) {
    return t >= from && t < until;
  }
  function deadline(label: string, t: number) {
    if (inWindow(t - day)) add(label + " · in 24 hours");
    if (inWindow(t)) add(label + " · due now");
  }
  function action(key: string, at: string, order = false) {
    const dict = order ? orderLabels : labels;
    if (inWindow(Date.parse(at)))
      add(Object.hasOwn(dict, key) ? dict[key] : "Project activity");
  }
  function email() {
    if (!counts.size) return null;
    const lines = Array.from(counts, ([label, n]) => label + " × " + n);
    const date = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dubai",
      dateStyle: "medium",
      timeStyle: "short",
    });
    return {
      to: [OWNER_EMAIL],
      subject:
        "Capistor · " +
        (counts.size === 1 ? lines[0] : "Project activity and reminders"),
      text: [
        "Private project summary",
        date.format(from) + " – " + date.format(until) + " Dubai time",
        "",
        ...lines,
        "",
        "Open your staff workspace for details.",
        "Orders",
        admin + "orders",
        "Events and access requests",
        admin + "event%20accounts",
        "Calendar",
        admin + "calendar",
      ].join("\n"),
    };
  }
  return { action, deadline, add, inWindow, email };
}

export async function projectEmail(db: DB, from: number, until: number) {
  const digest = projectCounts(from, until);
  const iso = (n: number) => new Date(n).toISOString();
  const events = await allRows((a, b) =>
    db
      .from("order_events")
      .select("order_id,created_at,kind")
      .gte("created_at", iso(from))
      .lt("created_at", iso(until))
      .order("created_at")
      .order("id")
      .range(a, b),
  );
  const changed = new Set(events.map((e) => e.order_id));
  for (const e of events) digest.action(e.kind, e.created_at, true);
  const orders = await allRows((a, b) =>
    db
      .from("client_orders")
      .select("id,due_at,updated_at,status")
      .or(
        "status.in.(in_progress,client_review,scoping),updated_at.gte." +
          iso(from),
      )
      .order("id")
      .range(a, b),
  );
  const live: string[] = [];
  for (const o of orders) {
    if (!changed.has(o.id) && digest.inWindow(Date.parse(o.updated_at)))
      digest.add("Order changed");
    if (["completed", "cancelled"].includes(o.status)) continue;
    if (o.due_at) digest.deadline("Order deadline", Date.parse(o.due_at));
    live.push(o.id);
  }
  const timeline = await rowsForIds(live, (ids) =>
    allRows((a, b) =>
      db
        .from("order_events")
        .select("order_id,kind,outcome")
        .in("order_id", ids)
        .in("kind", ["project_plan", "checkpoint"])
        .order("created_at")
        .order("id")
        .range(a, b),
    ),
  );
  const remaining = new Map<string, string[]>();
  for (const e of timeline) {
    if (e.kind === "checkpoint") remaining.get(e.order_id)?.shift();
    else {
      try {
        remaining.set(
          e.order_id,
          z
            .array(z.object({ due: z.iso.date() }))
            .parse(JSON.parse(e.outcome))
            .map((s) => s.due),
        );
      } catch {
        console.warn("Unable to read a checkpoint schedule");
      }
    }
  }
  for (const dates of remaining.values())
    for (const d of dates) digest.deadline("Checkpoint", stamp(d + "T09:00"));
  for (const table of ["project_meetings", "appointments"]) {
    const meetings = await allRows((a, b) =>
      db
        .from(table)
        .select("starts_at")
        .eq("status", "scheduled")
        .gte("starts_at", iso(from))
        .lt("starts_at", iso(until + day))
        .order("id")
        .range(a, b),
    );
    for (const m of meetings)
      digest.deadline("Meeting", Date.parse(m.starts_at));
  }
  const list = (prefix: string) =>
    allRows((a, b) =>
      db.storage
        .from(bucket)
        .list(prefix, {
          offset: a,
          limit: b - a + 1,
          sortBy: { column: "name", order: "asc" },
        }),
    );
  const requests = await list("access");
  for (const q of requests)
    if (digest.inWindow(Date.parse(q.created_at || "")))
      digest.add("Private access requested");
  const folders = await list("");
  for (const folder of folders) {
    if (!z.uuid().safeParse(folder.name).success) continue;
    const r = await read(db.storage, folder.name);
    const p = r.project;
    if (!p) {
      if (digest.inWindow(Date.parse(r.updated)))
        digest.add("Event account updated");
      continue;
    }
    for (const audit of p.audit) digest.action(audit.action, audit.at);
    for (const v of p.visits) {
      if (v.status === "Accepted")
        digest.deadline("Confirmed visit", stamp(v.start));
      if (
        ["Received", "Seen"].includes(v.status) &&
        digest.inWindow(stamp(v.start) - day)
      )
        digest.add("Visit awaiting decision · within 24 hours");
    }
    for (const date of p.deadlines)
      digest.deadline("Event document deadline", stamp(date + "T09:00"));
  }
  return digest.email();
}
