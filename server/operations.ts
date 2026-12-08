import { calendarRange } from "./scheduling.js";
import { z } from "zod";
import type { Context } from "./auth.js";
import { administrator, staffRole } from "./auth.js";
import { check } from "./runtime.js";
import { HttpError, id, text } from "./policy.js";
import { event, getOrder } from "./orders.js";
import { dispatchBookedOrderEmail, dispatchStaffAppointmentEmail } from "./notifications.js";
import { prepareAppointmentMeeting } from "./scheduling.js";

const OWNER_EMAIL = "krish.shoaib55@gmail.com";
const staffRoles = z.enum([
  "owner",
  "admin",
  "sales",
  "engineer",
  "support",
  "editor",
]);

export async function bootstrapOwner(ctx: Context) {
  if (ctx.user.email?.toLowerCase() !== OWNER_EMAIL || !ctx.user.email_confirmed_at)
    throw new HttpError(403, "This verified account is not the designated owner account");
  check(
    await ctx.db.from("staff_members").upsert({
      user_id: ctx.user.id,
      email: OWNER_EMAIL,
      display_name: "Shoaib Mustafa",
      role: "owner",
      active: true,
      updated_at: new Date().toISOString(),
    }),
  );
  return { ok: true };
}

function owner(ctx: Context) {
  administrator(ctx);
  if (ctx.role !== "owner")
    throw new HttpError(403, "Only the owner can manage staff access");
}

export async function listStaff(ctx: Context) {
  staffRole(ctx, ["owner", "admin"]);
  return check(
    await ctx.db
      .from("staff_members")
      .select("user_id,email,display_name,role,active,created_at")
      .order("created_at"),
  );
}

export async function saveStaff(ctx: Context, body: unknown) {
  owner(ctx);
  const b = z
    .object({
      email: z.string().email().transform((v) => v.toLowerCase()),
      display_name: text(150),
      role: staffRoles,
      active: z.boolean(),
    })
    .parse(body);
  if (b.email === OWNER_EMAIL && (b.role !== "owner" || !b.active))
    throw new HttpError(409, "The designated owner account cannot be disabled or demoted here");
  const listed = await ctx.db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listed.error) throw listed.error;
  let user = listed.data.users.find((u) => u.email?.toLowerCase() === b.email);
  let invited = false;
  if (!user) {
    const invite = await ctx.db.auth.admin.inviteUserByEmail(b.email, {
      data: { display_name: b.display_name },
    });
    if (invite.error) throw invite.error;
    user = invite.data.user;
    invited = true;
  }
  check(
    await ctx.db.from("staff_members").upsert({
      user_id: user.id,
      email: b.email,
      display_name: b.display_name,
      role: b.role,
      active: b.active,
      invited_by: ctx.user.id,
      updated_at: new Date().toISOString(),
    }),
  );
  return { ok: true, invited };
}

export async function customerSummaries(ctx: Context) {
  staffRole(ctx, ["owner", "admin", "sales", "support"]);
  const [profilesResult, eventsResult, ordersResult, supportResult, itemsResult] =
    await Promise.all([
      ctx.db.from("customer_profiles").select("*").order("created_at", { ascending: false }).limit(500),
      ctx.db.from("customer_events").select("user_id,event_type,item_id,metadata,created_at").not("user_id", "is", null).order("created_at",{ascending:false}).limit(10000),
      ctx.db.from("client_orders").select("id,item_id,client_id,payment_status").limit(5000),
      ctx.db.from("support_cases").select("order_id,case_type").in("case_type", ["refund", "dispute"]).limit(5000),
      ctx.db.from("shop_items").select("id,title").limit(1000),
    ]);
  const profiles = check(profilesResult);
  const events = check(eventsResult).reverse();
  const orders = check(ordersResult);
  const support = check(supportResult);
  const itemNames = new Map(check(itemsResult).map((i) => [i.id, i.title]));
  const clientByOrder = new Map(orders.map((o) => [o.id, o.client_id]));
  return profiles.map((p) => {
    const activity = events.filter((e) => e.user_id === p.user_id);
    const purchases = orders.filter((o) => o.client_id === p.user_id);
    const attributed = purchases.flatMap(o=>{
      const source=activity.find(e=>e.event_type==="checkout_details" && e.metadata?.action==="request_saved" &&
        e.item_id===o.item_id && e.metadata?.order===o.id)?.metadata?.search_source;
      return source==="google_ads" || source==="google_referral" ? [{source,status:o.payment_status}] : [];
    });
    const cases = support.filter((s) => clientByOrder.get(s.order_id) === p.user_id);
    return {
      ...p,
      visits: activity.filter((e) => e.event_type === "visit").length,
      product_views: activity.filter((e) => e.event_type === "product_view").length,
      checkout_starts: activity.filter((e) => e.event_type === "checkout_start").length,
      checkout_abandoned: activity.filter((e) => e.event_type === "checkout_abandoned").length,
      last_dropoff_stage: String(
        [...activity]
          .reverse()
          .find((e) => e.event_type === "checkout_abandoned")?.metadata?.stage || "",
      ),
      recent_products: [
        ...new Set(
          [...activity]
            .reverse()
            .map((e) => itemNames.get(e.item_id))
            .filter(Boolean),
        ),
      ].slice(0, 5),
      google_ads: attributed.filter(a=>a.source==="google_ads").length,
      google_paid: attributed.filter(a=>a.source==="google_ads" && a.status==="paid").length,
      google_referrals: attributed.filter(a=>a.source==="google_referral").length,
      orders: purchases.length,
      paid_orders: purchases.filter((o) => o.payment_status === "paid").length,
      refunds: cases.filter((s) => s.case_type === "refund").length,
      disputes: cases.filter((s) => s.case_type === "dispute").length,
    };
  });
}

export async function recordNegotiation(ctx: Context, body: unknown) {
  const b = z
    .object({
      order_id: id,
      document_id: id.nullable().optional(),
      document_kind: z.enum(["nda", "contract"]),
      event_type: z.enum(["commented", "objected", "accepted", "decision"]),
      clause_key: z.string().max(120).default(""),
      message: text(10000),
      previous_text: z.string().max(40000).default(""),
      proposed_text: z.string().max(40000).default(""),
      decision: z.string().max(10000).default(""),
    })
    .parse(body);
  await getOrder(ctx, b.order_id);
  if (ctx.isAdmin) {
    if (["accepted", "decision"].includes(b.event_type))
      staffRole(ctx, ["owner", "admin", "sales"]);
    else staffRole(ctx, ["owner", "admin", "sales", "engineer"]);
  }
  check(
    await ctx.db.from("document_negotiation_events").insert({
      ...b,
      document_id: b.document_id || null,
      actor_id: ctx.user.id,
      actor_party: ctx.isAdmin ? "company" : "client",
    }),
  );
  await event(
    ctx,
    b.order_id,
    "negotiation",
    `${b.document_kind.toUpperCase()} ${b.event_type}`,
    b.message,
    b.clause_key,
    b.decision,
  );
  return { ok: true };
}

export async function listCalendar(ctx: Context, month: string | null = null) {
  staffRole(ctx, ["owner", "admin", "sales", "support", "engineer"]);
  const range=calendarRange(month);
  const now = new Date().toISOString();
  const appointments = () => ctx.db.from("appointments").select("*,client_orders(reference)");
  const meetings = () => ctx.db.from("project_meetings").select("*,client_orders(reference)");
  const [slots, appointmentsInMonth, meetingsInMonth, upcomingCalls, upcomingMeetings, reservations, rescheduleTimes] = await Promise.all([
    ctx.db.from("availability_slots").select("id,starts_at,ends_at,status").gte("starts_at",range.start).lt("starts_at",range.end).order("starts_at").limit(500),
    appointments().lt("starts_at",range.end).gt("ends_at",range.start).order("starts_at").limit(500),
    meetings().lt("starts_at",range.end).gt("ends_at",range.start).order("starts_at").limit(500),
    appointments().eq("status","scheduled").gt("ends_at",now).order("starts_at").limit(8),
    meetings().eq("status","scheduled").gt("ends_at",now).order("starts_at").limit(8),
    ctx.db.from("call_reservations").select("id,order_id,starts_at,ends_at,expires_at,state,client_orders(reference)")
      .gte("starts_at",range.start).lt("starts_at",range.end).gt("ends_at",now)
      .in("state",["selected","checkout"]).order("starts_at").limit(500),
    ctx.db.from("availability_slots").select("id,starts_at,ends_at,status").gte("starts_at",now)
      .eq("status","open").order("starts_at").limit(500),
  ]);
  return {
    slots: check(slots), rescheduleTimes:check(rescheduleTimes), appointments: check(appointmentsInMonth), meetings: check(meetingsInMonth),
    upcoming: [
      ...check(upcomingCalls).map(call => ({...call, kind: "consultation"})),
      ...check(upcomingMeetings).map(meeting => ({...meeting, kind: "project"})),
    ].sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)).slice(0,8),
    reservations: check(reservations).filter(hold => hold.state==="checkout" || Date.parse(hold.expires_at)>Date.now()),
  };
}

export async function addAvailability(ctx: Context, body: unknown) {
  staffRole(ctx, ["owner", "admin", "sales"]);
  const b = z.object({ starts_at:z.string().datetime(), ends_at:z.string().datetime() }).parse(body);
  const result = await ctx.db.rpc("add_calendar_slot",{p_actor:ctx.user.id,p_start:b.starts_at,p_end:b.ends_at});
  if (result.error?.code === "P0001")
    throw new HttpError(409,"Choose an open future time with an end after the start. This time overlaps the calendar or is already past.");
  return {id:check(result)};
}

export async function setAvailability(ctx: Context, body: unknown) {
  staffRole(ctx, ["owner", "admin", "sales"]);
  const b = z.object({id, status:z.enum(["open", "blocked"])}).parse(body);
  const changed = check(await ctx.db.rpc("set_calendar_slot",{p_id:b.id,p_status:b.status}));
  if (!changed) throw new HttpError(409,"This time is booked, held or already past. Manage its appointment instead.");
  return {ok:true};
}

export async function availableSlots(ctx: Context, orderId: string) {
  const order = await getOrder(ctx, orderId);
  if (!order.item_snapshot.booking_required)
    throw new HttpError(409, "This order does not require an appointment");
  return check(
    await ctx.db
      .from("availability_slots")
      .select("id,starts_at,ends_at")
      .eq("status", "open")
      .gte("starts_at", new Date().toISOString())
      .order("starts_at")
      .limit(60),
  );
}

export async function bookAppointment(ctx: Context, body: unknown) {
  const b = z
    .object({ order_id: id, slot_id: id, timezone: text(100) })
    .parse(body);
  await getOrder(ctx, b.order_id);
  const appointmentId = check(
    await ctx.db.rpc("book_consultation", {
      p_order: b.order_id,
      p_slot: b.slot_id,
      p_user: ctx.user.id,
      p_timezone: b.timezone,
    }),
  );
  // Email failure must not undo or disguise a successfully booked appointment.
  try {
    await prepareAppointmentMeeting(ctx.db, appointmentId);
    await dispatchBookedOrderEmail(ctx,b.order_id);
    await dispatchStaffAppointmentEmail(ctx,b.order_id,appointmentId);
  }
  catch { console.warn('Appointment email dispatch unavailable; booking is saved'); }
  return { id: appointmentId };
}

export async function updateAppointment(ctx: Context, body: unknown) {
  staffRole(ctx, ["owner", "admin", "sales", "support"]);
  const b = z
    .object({
      id,
      slot_id: id.nullish(),
      meeting_url: z.string().url().max(2000).refine((value) => {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password;
      }, "Use an HTTPS meeting link without embedded credentials").or(z.literal("")),
      status: z.enum(["scheduled", "completed", "cancelled", "no_show"]),
      notes: z.string().max(5000),
    })
    .parse(body);
  const changed = check(await ctx.db.rpc("change_consultation_and_notify", {
    p_id: b.id,
    p_actor: ctx.user.id,
    p_status: b.status,
    p_slot: b.slot_id ?? null,
    p_url: b.meeting_url,
    p_notes: b.notes,
  }));
  if (!changed) throw new HttpError(409, "This change is unavailable. Refresh the calendar and choose an open future time to reschedule.");
  return { ok: true };
}

export async function createSupportCase(ctx: Context, body: unknown) {
  const b = z
    .object({
      order_id: id,
      case_type: z.enum(["support", "refund", "return", "engineering_flaw", "dispute"]),
      subject: text(200),
      detail: text(20000),
      requested_remedy: z.string().max(5000),
    })
    .parse(body);
  await getOrder(ctx, b.order_id);
  const result = check(
    await ctx.db
      .from("support_cases")
      .insert({ ...b, opened_by: ctx.user.id })
      .select("*")
      .single(),
  );
  await event(ctx, b.order_id, "support", "Support ticket opened", `${b.case_type}: ${b.subject}`, b.detail, b.requested_remedy);
  return result;
}

export async function updateSupportCase(ctx: Context, body: unknown) {
  staffRole(ctx, ["owner", "admin", "support"]);
  const b = z
    .object({
      id,
      status: z.enum(["open", "investigating", "waiting_customer", "approved", "resolved", "rejected", "closed"]),
      decision: z.string().max(20000),
    })
    .parse(body);
  const current = check(
    await ctx.db.from("support_cases").select("*").eq("id", b.id).single(),
  );
  check(
    await ctx.db
      .from("support_cases")
      .update({ ...b, updated_at: new Date().toISOString() })
      .eq("id", b.id),
  );
  await event(ctx, current.order_id, "support", "Support ticket updated", b.status, "", b.decision);
  return { ok: true };
}
