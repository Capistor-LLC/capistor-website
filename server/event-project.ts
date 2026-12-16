import {
  billingInputs,
  applyBilling,
  billingView,
  paused,
} from "./event-billing.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { staffRole, type Context } from "./auth.js";
import { check } from "./runtime.js";
import { HttpError } from "./policy.js";
import { append, bucket, read, type RecordData } from "./event-ledger.js";
import {
  active,
  visitPrice,
  termsKey,
  allowed,
  estimate,
  kinds,
  localTime,
  notice,
  overlap,
  stamp,
  usable,
  type Project,
  type ProjectView,
  type Visit,
  type Window,
} from "../src/commerce/eventVisitModel.js";
import { issues } from "../src/commerce/eventLedger.js";
import { allRows } from "./pagination.js";
const id = z.uuid(),
  date = z.iso.date(),
  time = z.iso.time({ precision: -1 });
const local = z
  .string()
  .refine(
    (t) =>
      t.length === 16 &&
      t[10] === "T" &&
      date.safeParse(t.slice(0, 10)).success &&
      time.safeParse(t.slice(11)).success,
  );
const text = z.string().trim().min(1).max(420),
  amount = z.number().int().nonnegative().max(1000000);
const input = z.discriminatedUnion("action", [
  ...billingInputs,
  z.object({
    action: z.literal("open"),
    preview: z.enum(["lead", "billing", "operations"]).optional(),
  }),
  z.object({
    action: z.literal("suggest"),
    start: local,
    minutes: z.number().int().positive().max(720),
    location: text,
    purpose: text,
  }),
  z.object({ action: z.literal("dismiss"), suggestion: id }),
  z.object({ action: z.literal("file"), key: id }),
  z.object({
    action: z.literal("grant"),
    email: z.email(),
    lead: z.boolean(),
    finance: z.boolean(),
    reminders: z.boolean().optional(),
  }),
  z.object({ action: z.literal("revoke"), member: id }),
  z.object({
    action: z.literal("rates"),
    first: amount,
    extra: amount,
    min: z.number().int().min(1),
    max: z.number().int().max(720),
    start: date,
    end: date,
    open: z.number().int().min(0).max(1410),
    close: z.number().int().min(30).max(1440),
  }),
  z.object({
    action: z.literal("request"),
    path: z.enum(["standard", "short"]).optional(),
    accept: z.literal(true).optional(),
    policy: z.string().max(180).optional(),
    replace: id.optional(),
    suggestion: id.optional(),
    start: local,
    minutes: z.number().int().positive(),
    limit: z.number().int().min(0).max(720),
    kind: z.enum(kinds),
    location: text,
    purpose: text,
    credit: z.boolean(),
    estimate: amount,
    limitFils: amount,
  }),
  z.object({ action: z.literal("cancel"), visit: id }),
  z.object({
    action: z.literal("status"),
    visit: id,
    status: z.enum(["Seen", "Accepted", "Declined", "Completed", "ETA"]),
    eta: local.optional(),
    message: z.string().trim().max(250),
    actual: amount.optional(),
    verified: z.literal(true).optional(),
  }),
  z.object({
    action: z.literal("part"),
    part: z.string().max(120),
    name: text,
    qty: text,
    status: text,
    detail: z.string().trim().max(350),
  }),
  z.object({
    action: z.literal("scope"),
    index: z.number().int().nonnegative(),
    done: z.boolean(),
  }),
  z.object({
    action: z.literal("work"),
    date,
    start: time,
    end: time,
    service: text,
    location: text,
    detail: text,
    included: z.number().int().nonnegative(),
    billable: z.number().int().nonnegative(),
    row: id.optional(),
  }),
  z.object({ action: z.literal("update"), text }),
]);
type Change = z.infer<typeof input>;
const unavailable = () => new HttpError(404, "Project unavailable.");
function requireValid(ok: unknown, message: string): asserts ok {
  if (!ok) throw new HttpError(409, message);
}
function permission(ok: unknown): asserts ok {
  if (!ok)
    throw new HttpError(403, "This action requires a different project role.");
}
export function projectAccess(ctx: Context, p: Project) {
  if (ctx.role) {
    staffRole(ctx, ["admin", "owner"]);
    return {
      staff: true,
      owner: ctx.role === "owner",
      finance: true,
      lead: false,
    };
  }
  const m = p.members.find(
    (x) => x.id === ctx.user.id && x.email === ctx.user.email?.toLowerCase(),
  );
  if (!m || !ctx.user.email_confirmed_at) throw unavailable();
  return { staff: false, owner: false, lead: m.lead, finance: m.finance };
}
type Access = ReturnType<typeof projectAccess>;
// The imported counts already include every opening work entry. Only a
// completed physical visit changes them, regardless of how many rows it has.
function locationCounts(p: Project) {
  const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const sites = new Map(p.locations.map((s) => [key(s.name), { ...s }]));
  for (const v of p.visits) {
    if (v.status !== "Completed" || v.kind === "Extra hours") continue;
    const name = key(v.location);
    const site = sites.get(name) || { name: v.location, visits: 0 };
    site.visits++;
    sites.set(name, site);
  }
  return [...sites.values()];
}
export function projectView(
  r: RecordData,
  a: Access,
  busy: Window[],
): ProjectView {
  const p = r.project!;
  const billing = r.settlement ? billingView(r, a.owner) : undefined;
  return {
    id: r.id,
    version: r.version,
    ...a,
    ...(r.gallery && !r.shared && !r.hash ? { media: r.gallery.view } : {}),
    locations: locationCounts(p),
    suggestions: p.suggestions,
    ...(a.staff ? { audit: p.audit } : {}),
    completed: p.completed,
    total: p.total,
    inventoryNote: p.inventoryNote,
    title: p.title,
    summary: p.summary,
    scope: p.scope,
    inventory: p.inventory,
    updates: p.updates,
    log: p.log,
    documents: p.documents.filter((d) => a.finance || d.kind === "Project"),
    financial: a.finance && !billing ? p.financial : [],
    ...(billing
      ? { paused: paused(billing), ...(a.finance ? { billing } : {}) }
      : {}),
    ...(a.owner ? { members: p.members } : {}),
    ...(a.lead || a.staff ? { terms: r.settlement?.terms } : {}),
    ...(a.staff || a.lead ? { rates: p.rates } : {}),
    busy: a.lead ? busy : [],
    visits: p.visits.map(({ estimate, limitFils, consent, settled, ...v }) =>
      a.staff
        ? { ...v, estimate, limitFils, consent, settled }
        : a.finance || a.lead
          ? { ...v, estimate, limitFils, ...(a.finance ? { settled } : {}) }
          : v,
    ),
  };
}
function reserved(v: Visit) {
  return { start: v.start, minutes: v.minutes + v.limit };
}
function visitFor(p: Project, id: string) {
  const v = p.visits.find((x) => x.id === id);
  if (!v) throw unavailable();
  return v;
}
export function applyChange(
  r: RecordData,
  a: Access,
  b: Change,
  busy: Window[],
  now = Date.now(),
  actor = "",
) {
  if (
    b.action === "transfer" ||
    b.action === "unmatched" ||
    b.action === "verify-bank" ||
    b.action === "apply-reserve" ||
    b.action === "charge"
  )
    return applyBilling(r, a, b, now, actor);
  if (
    r.settlement &&
    (b.action === "request" ||
      b.action === "suggest" ||
      (b.action === "status" &&
        ["Accepted", "ETA", "Completed"].includes(b.status)))
  )
    requireValid(
      !paused(billingView(r, false), now),
      "New services are paused. Please contact your project lead.",
    );
  const p = r.project!,
    at = new Date(now).toISOString();
  const update = (text: string) => p.updates.unshift({ at, text });
  const modify = (v: Visit) =>
    requireValid(
      active(v) && stamp(v.start) >= now + notice,
      "Changes require at least 24 hours before the current start.",
    );
  if (b.action === "suggest") {
    permission(!a.staff);
    requireValid(
      stamp(b.start) >= now + notice &&
        b.start.slice(0, 10) >= p.rates.start &&
        b.start.slice(0, 10) <= p.rates.end,
      "Choose a time within the project period, at least 24 hours ahead.",
    );
    p.suggestions.unshift({
      id: randomUUID(),
      at,
      start: b.start,
      minutes: b.minutes,
      location: b.location,
      purpose: b.purpose,
      closed: false,
    });
    return;
  }
  if (b.action === "dismiss" || (b.action === "request" && b.suggestion)) {
    permission(a.lead);
    const s = p.suggestions.find((x) => x.id === b.suggestion && !x.closed);
    requireValid(s, "Already reviewed.");
    s.closed = true;
    if (b.action === "dismiss") return;
  }
  if (b.action === "request") {
    permission(a.lead);
    const old = b.replace ? visitFor(p, b.replace) : undefined;
    if (old) {
      modify(old);
      requireValid(
        old.kind === b.kind,
        "Cancel the existing request before changing its type.",
      );
    }
    const terms = r.settlement?.terms;
    const short = b.path === "short";
    if (terms)
      requireValid(
        b.accept && b.policy === termsKey(p.rates, terms) && actor,
        "Review and accept the current service terms.",
      );
    else requireValid(!short, "Short-notice requests are unavailable.");
    const blocks = [
      ...busy,
      ...p.visits.filter((v) => active(v) && v !== old).map(reserved),
    ];
    requireValid(
      allowed(
        p.rates,
        { start: b.start, minutes: b.minutes + b.limit },
        now,
        blocks,
        b.path,
      ) && b.minutes >= p.rates.min,
      short
        ? "Select an open time within the next 24 hours, including any extension."
        : "Choose a free time in the service period, at least 24 hours ahead.",
    );
    const price = (minutes: number) =>
      terms
        ? visitPrice(
            p.rates,
            terms,
            b.kind,
            { start: b.start, minutes },
            usable(p.visits, old?.id),
            now,
          )
        : {
            ...estimate(p.rates, b.kind, minutes, usable(p.visits, old?.id)),
            rush: 0,
            outside: 0,
            overnight: false,
          };
    const quoted = price(b.minutes),
      maximum = price(b.minutes + b.limit),
      limitFils = maximum.estimate;
    const held = short && !quoted.overnight && terms ? limitFils : 0;
    if (short && !quoted.overnight && terms) {
      const account = billingView(r, false);
      requireValid(
        account.reserve - account.reserved >=
          Math.max(held, terms.reserveMinimum),
        "Short-notice support needs a verified reserve. Please contact the billing lead.",
      );
    }
    const q = { credit: quoted.credit, estimate: quoted.estimate };
    const consent = terms
      ? {
          by: actor,
          at,
          terms: { ...terms },
          first: p.rates.first,
          extra: p.rates.extra,
          outside: quoted.outside,
          rush: quoted.rush,
          maxOutside: maximum.outside,
          held,
        }
      : undefined;

    requireValid(
      q.credit === b.credit &&
        q.estimate === b.estimate &&
        b.limitFils === limitFils,
      "Estimate changed. Reload and review before submitting.",
    );
    if (old) {
      old.status = "Cancelled";
      old.history.push({
        at,
        event: "Replaced by request for " + b.start.replace("T", " "),
      });
    }
    p.visits.unshift({
      id: randomUUID(),
      start: b.start,
      minutes: b.minutes,
      kind: b.kind,
      limit: b.limit,
      location: b.location,
      purpose: b.purpose,
      ...q,
      short,
      consent,
      limitFils,
      status: "Received",
      history: [
        { at, event: old ? "Reschedule received" : "Request received" },
      ],
    });
    return;
  }
  if (b.action === "cancel") {
    const v = visitFor(p, b.visit);
    if (a.owner && v.short)
      requireValid(
        active(v) && stamp(v.start) > now,
        "Only pending or future urgent visits can be cancelled.",
      );
    else {
      permission(a.lead);
      modify(v);
    }
    v.status = "Cancelled";
    v.history.push({
      at,
      event: a.owner ? "Cancelled by Shoaib" : "Cancelled by project lead",
    });
    return;
  }
  permission(a.staff);
  if (b.action === "status") {
    const v = visitFor(p, b.visit);
    requireValid(active(v), "Request already closed.");
    if (v.short && (b.status === "Accepted" || b.status === "Declined"))
      permission(a.owner);
    if (b.status === "Seen") {
      permission(a.owner);
      requireValid(v.status === "Received", "Already reviewed.");
    }
    if (b.status === "Accepted")
      requireValid(
        v.status === "Seen" &&
          stamp(v.start) > now &&
          !busy.some((i) => overlap(i, reserved(v))),
        "Mark seen first and check availability.",
      );
    if (b.status === "Declined")
      requireValid(v.status !== "Accepted", "This visit is confirmed.");
    if (b.status === "Completed")
      requireValid(
        v.status === "Accepted" && stamp(v.start) <= now,
        "Only a confirmed visit after its start can be completed.",
      );
    if (b.status === "ETA") {
      requireValid(
        v.status === "Accepted" && b.eta && stamp(b.eta) > now,
        "Set a future ETA for a confirmed visit.",
      );
      v.eta = b.eta;
    } else v.status = b.status;
    if (b.status === "Completed" && v.consent?.held) {
      permission(a.owner);
      requireValid(
        b.verified && b.actual !== undefined && b.actual <= v.consent.held,
        "Verify actual charges within the reserved limit.",
      );
      if (b.actual) {
        const ref =
          "Visit " + v.start.replace("T", " ") + " · " + v.id.slice(0, 8);
        const who = actor || v.id;
        applyBilling(
          r,
          a,
          {
            action: "charge",
            ref,
            amount: b.actual,
            label: v.kind + " · " + v.start.replace("T", " "),
            visit: v.id,
            due: localTime(now).slice(0, 10),
            confirmed: true,
          },
          now,
          who,
        );
        applyBilling(
          r,
          a,
          {
            action: "apply-reserve",
            bill: ref,
            amount: b.actual,
            confirmed: true,
          },
          now,
          who,
        );
      }
      v.settled = b.actual;
    }
    const label =
      b.status === "Seen"
        ? "Seen by Shoaib"
        : b.status === "ETA"
          ? "Updated ETA " + v.eta!.replace("T", " ")
          : b.status;
    v.history.push({ at, event: label + (b.message ? " · " + b.message : "") });
    return;
  }
  if (b.action === "rates") {
    permission(a.owner);
    requireValid(
      b.start <= b.end &&
        b.min <= b.max &&
        b.close - b.open >= b.max &&
        b.open % 30 === 0 &&
        b.close % 30 === 0 &&
        b.first > 0 &&
        b.extra > 0,
      "Check rate, duration and service dates.",
    );
    const { first, extra, min, max, start, end, open, close } = b;
    Object.assign(p.rates, { first, extra, min, max, start, end, open, close });
    return;
  }
  if (b.action === "part") {
    const { part, name, qty, status, detail } = b;
    const index = p.inventory.findIndex((i) => i.id === part);
    requireValid(!part || index !== -1, "Item unavailable.");
    p.inventory[index === -1 ? p.inventory.length : index] = {
      id: part || randomUUID(),
      category: p.inventory[index]?.category || "Additional items",
      asOf: localTime(now).slice(0, 10),
      name,
      qty,
      status,
      detail,
    };
    update("Inventory · " + name + " · " + qty + " · " + status);
    return;
  }
  if (b.action === "scope") {
    const s = p.scope[b.index];
    if (!s) throw unavailable();
    s.done = b.done;
    update(s.name + (s.done ? " · Complete" : " · Reopened"));
    return;
  }
  if (b.action === "update") {
    update(b.text);
    return;
  }
  if (b.action === "work") {
    const { date, start, end, location, detail, service, included, billable } =
      b;
    const minutes =
      (stamp(date + "T" + end) - stamp(date + "T" + start)) / 60000;
    requireValid(
      minutes > 0 &&
        included + billable <= minutes &&
        stamp(date + "T" + end) <= now,
      "Check the actual times and billed minutes.",
    );
    const old = b.row ? p.log.find((x) => x.row === b.row) : undefined;
    if (b.row && (!old || old.opening)) throw unavailable();
    const row = b.row ?? randomUUID();
    const entry = r.ledger.rows.find((e) => e.id === row);
    if (old)
      requireValid(
        entry && entry.state === "Logged" && !entry.amount && !entry.cost,
        "Financial entries require separate review.",
      );
    const change = {
      date,
      start,
      end,
      text: service + " · " + location + " · " + detail,
    };
    if (entry) Object.assign(entry, change);
    else
      r.ledger.rows.push({
        ...change,
        id: row,
        kind: "On site",
        visible: false,
        cost: 0,
        amount: 0,
        state: "Logged",
      });
    const problem = issues(r.ledger.rows);
    requireValid(!problem, problem);
    const item = {
      row,
      date,
      start,
      end,
      location,
      detail,
      service,
      included,
      billable,
    };
    if (old) Object.assign(old, item);
    else p.log.push(item);
    update(
      (old ? "Time adjusted" : "Work logged") + " · " + date + " · " + service,
    );
    return;
  }
  throw unavailable();
}

// Only couple existing open slots to a visit on staff confirmation. Store the
// IDs privately so that cancellation never reopens an unrelated blocked slot.
async function hold(ctx: Context, v: Visit) {
  const start = stamp(v.start);
  const slots = check(
    await ctx.db
      .from("availability_slots")
      .update({ status: "blocked" })
      .eq("status", "open")
      .gt("ends_at", new Date(start).toISOString())
      .lt(
        "starts_at",
        new Date(start + reserved(v).minutes * 60000).toISOString(),
      )
      .select("id"),
  );
  return slots.map((x) => x.id as string);
}
async function release(ctx: Context, ids: string[]) {
  if (ids.length)
    check(
      await ctx.db
        .from("availability_slots")
        .update({ status: "open" })
        .in("id", ids)
        .eq("status", "blocked")
        .gt("starts_at", new Date().toISOString()),
    );
}
async function calendar(ctx: Context, p: Project, skip: string[] = []) {
  const lo = new Date(
    Math.max(Date.now() - 86400000, stamp(p.rates.start + "T00:00")),
  ).toISOString();
  const hi = new Date(stamp(p.rates.end + "T00:00") + 86400000).toISOString();
  if (lo >= hi) return [];
  const occupied = await Promise.all(
    [
      "availability_slots",
      "appointments",
      "project_meetings",
      "call_reservations",
    ].map((table) =>
      allRows<{ starts_at: string; ends_at: string }>((a, b) => {
        const q = ctx.db
          .from(table)
          .select("starts_at,ends_at")
          .gt("ends_at", lo)
          .lt("starts_at", hi)
          .order("starts_at")
          .order("id")
          .range(a, b);
        if (table === "availability_slots") {
          const rows = q.neq("status", "open");
          return skip.length
            ? rows.not("id", "in", "(" + skip.join(",") + ")")
            : rows;
        }
        if (table === "call_reservations")
          return q.or(
            "state.eq.checkout,and(state.eq.selected,expires_at.gt." +
              new Date().toISOString() +
              ")",
          );
        return q.eq("status", "scheduled");
      }),
    ),
  );
  return occupied.flat().map((v) => ({
    start: localTime(Date.parse(v.starts_at)),
    minutes: Math.ceil(
      (Date.parse(v.ends_at) - Date.parse(v.starts_at)) / 60000,
    ),
  }));
}
async function findMember(ctx: Context, email: string) {
  for (let page = 1; ; page++) {
    const result = await ctx.db.auth.admin.listUsers({ page, perPage: 500 });
    if (result.error) throw new HttpError(503, "Unable to verify account.");
    const user = result.data.users.find(
      (u) =>
        u.email?.toLowerCase() === email &&
        u.email_confirmed_at &&
        !u.is_anonymous,
    );
    if (user) {
      const staff = check(
        await ctx.db
          .from("staff_members")
          .select("user_id")
          .eq("user_id", user.id)
          .maybeSingle(),
      );
      requireValid(!staff, "Staff must use the staff workspace.");
      return user.id;
    }
    if (result.data.users.length < 500)
      throw new HttpError(
        409,
        "No verified customer account matches. No invitation sent.",
      );
  }
}
// Membership pointers are hints only. A revoked or stale pointer grants no rights.
export async function eventProject(ctx: Context, raw: unknown) {
  const store = ctx.db.storage;
  const op = z
    .object({
      action: z.string(),
      id: id.optional(),
      version: z.number().int().optional(),
    })
    .parse(raw);
  if (op.action === "access") {
    permission(!ctx.role && ctx.user.email_confirmed_at && ctx.user.email);
    const result = await store.from(bucket).upload(
      "access/" + ctx.user.id,
      Buffer.from(
        JSON.stringify({
          project: z.object({ project: text }).parse(raw).project,
          email: ctx.user.email,
          at: new Date().toISOString(),
        }),
      ),
      { upsert: false, contentType: "application/json" },
    );
    if (
      result.error &&
      !/duplicate|exists|conflict/i.test(result.error.message)
    )
      throw new HttpError(503, "Could not submit request.");
    return { ok: true };
  }
  if (op.action === "inbox" || op.action === "resolve") {
    staffRole(ctx, ["owner"]);
    if (op.action === "resolve") {
      const user = id.parse(op.id);
      const file = check(await store.from(bucket).download("access/" + user));
      check(
        await store.from(bucket).upload(
          "resolved/" + user + "/" + randomUUID() + ".json",
          Buffer.from(
            JSON.stringify({
              request: JSON.parse(await file.text()),
              by: ctx.user.id,
              at: new Date().toISOString(),
            }),
          ),
          { upsert: false, contentType: "application/json" },
        ),
      );
      check(await store.from(bucket).remove(["access/" + user]));
      return { ok: true };
    }
    const pending = check(
      await store.from(bucket).list("access", { limit: 30 }),
    );
    return Promise.all(
      pending.map(async (file) => ({
        id: file.name,
        ...JSON.parse(
          await check(
            await store.from(bucket).download("access/" + file.name),
          ).text(),
        ),
      })),
    );
  }
  if (op.action === "list") {
    if (ctx.role) return [];
    const pointers = check(
      await store.from(bucket).list("members/" + ctx.user.id, { limit: 100 }),
    );
    const projects = [];
    for (const file of pointers) {
      if (!id.safeParse(file.name).success) continue;
      const r = await read(store, file.name);
      if (
        !r.project ||
        !r.project.members.some(
          (m) =>
            m.id === ctx.user.id &&
            ctx.user.email_confirmed_at &&
            m.email === ctx.user.email?.toLowerCase(),
        )
      )
        continue;
      projects.push({ id: r.id, title: r.project.title, version: r.version });
    }
    return projects;
  }
  const b = input.parse(raw);
  const r = await read(store, id.parse(op.id)),
    p = r.project;
  if (!p) throw unavailable();
  const a = projectAccess(ctx, p);
  if (b.action === "open" && b.preview) {
    permission(a.owner);
    const lead = b.preview !== "operations";
    return projectView(
      r,
      { owner: false, staff: false, lead, finance: b.preview === "billing" },
      lead ? await calendar(ctx, p) : [],
    );
  }
  if (b.action === "file") {
    const doc = p.documents.find((d) => d.key === b.key);
    if (!doc || (!a.finance && doc.kind !== "Project")) throw unavailable();
    const pdf = check(
      await store.from(bucket).download(r.id + "/portal/" + doc.key + ".pdf"),
    );
    return Buffer.from(await pdf.arrayBuffer());
  }
  if (b.action !== "open")
    requireValid(
      op.version === r.version,
      "Project updated. Refresh and review the latest details.",
    );
  const releasing =
    b.action === "cancel"
      ? b.visit
      : b.action === "request"
        ? b.replace
        : undefined;
  const accepting = b.action === "status" && b.status === "Accepted";
  const blocks = r.visitBlocks || {};
  const busy =
    a.lead || accepting
      ? await calendar(ctx, p, a.lead ? Object.values(blocks).flat() : [])
      : [];
  if (b.action === "open") return projectView(r, a, busy);
  if (b.action === "grant" || b.action === "revoke") {
    permission(a.owner);
    if (b.action === "revoke") {
      requireValid(
        p.members.some((m) => m.id === b.member),
        "Member already removed.",
      );
      p.members = p.members.filter((m) => m.id !== b.member);
    } else {
      const email = b.email.toLowerCase(),
        member = await findMember(ctx, email);
      check(
        await store
          .from(bucket)
          .upload("members/" + member + "/" + r.id, Buffer.from("{}"), {
            upsert: true,
            contentType: "application/json",
          }),
      );
      p.members = p.members.filter((m) => m.id !== member);
      p.members.push({
        id: member,
        email,
        finance: b.finance,
        lead: b.lead,
        ...(r.settlement && b.finance && b.reminders
          ? {
              remindersApproved: {
                at: new Date().toISOString(),
                by: ctx.user.id,
              },
            }
          : {}),
      });
    }
  } else applyChange(r, a, b, busy, Date.now(), ctx.user.id);
  const what = b.action === "status" ? b.status : b.action;
  const target =
    b.action === "grant"
      ? b.email
      : b.action === "revoke"
        ? b.member
        : b.action === "request"
          ? p.visits[0].id
          : b.action === "suggest"
            ? p.suggestions[0].id
            : b.action === "part"
              ? b.name
              : "visit" in b
                ? b.visit
                : "suggestion" in b
                  ? b.suggestion
                  : "";
  p.audit.unshift({
    at: new Date().toISOString(),
    by: ctx.user.email || ctx.user.id,
    action: what,
    target: target || "",
  });
  r.author = ctx.user.id;
  r.version++;
  r.updated = new Date().toISOString();
  let held: string[] = [];
  let committing = false;
  try {
    if (accepting) {
      const v = visitFor(p, b.visit);
      held = await hold(ctx, v);
      const conflicts = await calendar(ctx, p, held);
      requireValid(
        !conflicts.some((i) => overlap(i, reserved(v))),
        "The calendar has changed. Please review availability.",
      );
      r.visitBlocks = { ...blocks, [v.id]: held };
    }
    if (releasing && blocks[releasing]) {
      r.visitBlocks = { ...blocks };
      delete r.visitBlocks[releasing];
    }
    committing = true;
    await append(store, r);
  } catch (error) {
    // On an ambiguous storage error keep the calendar closed until reviewed.
    if (!committing || (error instanceof HttpError && error.status === 409))
      await release(ctx, held);
    throw error;
  }
  if (releasing) await release(ctx, blocks[releasing] || []);
  return projectView(r, a, busy);
}
