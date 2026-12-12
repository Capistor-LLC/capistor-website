import {projectVersions} from "./project-versions.js";
import {isPrivateDelivery,type RevisionLink} from "../src/commerce/versionModel.js";
import { callBookingConflict, selectedCall } from "./scheduling.js";
import { consultationSlug } from "../src/commerce/consultation.js";
import {emailReadiness} from "./zoho.js";
import { HOURLY_SLUG, hourlyOrder, hourlyView } from "./hourly.js";
import { checklistHistory } from "./delivery-checks.js";
import { checkpointEmail, projectOrder, readPlan } from "./checkpoints.js";
import { allRows, rowsForIds } from "./pagination.js";
import { randomUUID } from "node:crypto";
import type { Context } from "./auth.js";
import { check } from "./runtime.js";
import {
  HttpError,
  assertOwner,
  orderSchema,
  totalFor,
  renderTemplate,
  sha256,
} from "./policy.js";
import { canManageOrders, canManageFiles } from "./access.js";
import { prototypeOffer } from "../src/commerce/prototype.js";
import { money } from "../src/commerce/types.js";
export async function getOrder(ctx: Context, orderId: string) {
  const order = check(
    await ctx.db
      .from("client_orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle(),
  );
  if (!order) throw new HttpError(404, "Order not found");
  assertOwner(order.client_id, ctx.user.id, canManageOrders(ctx));
  return order;
}
export async function event(
  ctx: Context,
  orderId: string,
  kind: string,
  title: string,
  detail = "",
  findings = "",
  outcome = "",
) {
  check(
    await ctx.db.from("order_events").insert({
      order_id: orderId,
      actor_id: ctx.user.id,
      kind,
      title,
      detail,
      findings,
      outcome,
    }),
  );
}
export async function agreementsReady(
  ctx: Context,
  orderId: string,
  kind?: string,
) {
  const order = await getOrder(ctx, orderId);
  if (
    order.item_snapshot.kind === "digital" ||
    order.item_snapshot.agreement_required === false
  )
    return true;
  const docs = check(
    await ctx.db
      .from("order_documents")
      .select("*")
      .eq("order_id", orderId)
      .order("version", { ascending: false }),
  );
  for (const k of kind ? [kind] : ["nda", "contract"]) {
    const d = docs.find((x) => x.kind === k);
    if (!d || d.status !== "issued") return false;
    const signs = check(
      await ctx.db
        .from("document_signatures")
        .select("party,document_sha256")
        .eq("document_id", d.id),
    );
    if (
      !["client", "company"].every((p) =>
        signs.some((s) => s.party === p && s.document_sha256 === d.sha256),
      )
    )
      return false;
  }
  return true;
}
export async function createOrder(ctx: Context, body: unknown, release?: {ticket:import("./private-release.js").Release;version:string}, revision?:RevisionLink) {
  const b = orderSchema.parse(body);
  const existing = check(
    await ctx.db
      .from("client_orders")
      .select("id")
      .eq("client_id", ctx.user.id)
      .eq("request_key", b.request_key)
      .maybeSingle(),
  );
  if (existing) return existing;
  const allowed = check(
    await ctx.db.rpc("consume_api_limit", {
      p_key: `orders:${ctx.user.id}`,
      p_limit: 10,
      p_seconds: 3600,
    }),
  );
  if (!allowed)
    throw new HttpError(429, "Order limit reached. Please contact Capistor.");
  let item = check(
    await ctx.db
      .from("shop_items")
      .select("*")
      .eq("id", b.item_id)
      .eq("published", !release)
      .maybeSingle(),
  );
  const settings = check(
    await ctx.db.from("business_settings").select("*").eq("id", true).single(),
  );
  if (
    !item ||
    !settings.legal_approved ||
    !settings.terms ||
    !settings.privacy ||
    !settings.refund_policy
  )
    throw new HttpError(
      409,
      "Online ordering is not open yet. Please contact Capistor for a proposal.",
    );
  if (release) {
    const {ticket,version}=release;
    if(item.id!==ticket.item || item.slug!=="private-release-"+ticket.item || item.kind!=="digital" ||
      item.price_minor!==ticket.cents || item.currency!=="USD" || item.tax_bps || item.requires_quote ||
      item.version!==String(ticket.revision) || !settings.stripe_enabled || ticket.until<=Date.now() ||
      sha256(JSON.stringify([item.title,item.scope,item.license_text,settings.terms,settings.privacy,settings.refund_policy]))!==version)
      throw new HttpError(409,"Review the latest project details before ordering.");
  } else if (item.slug==="3d-printing" || item.slug.startsWith("private-release-") || (!item.checkout_enabled && !item.requires_quote))
    throw new HttpError(409, "This item is not available to order yet");
  if (b.prototype) {
    if (item.slug !== "custom-pcb-design" || !item.requires_quote || item.kind !== "service")
      throw new HttpError(400,"Invalid prototype request");
    item = prototypeOffer(item);
  }
  const scheduledCall = item.slug === consultationSlug;
  if (scheduledCall && (!b.call_slot_id || b.brief.length < 30))
    throw new HttpError(400, "Select a time and describe the question you want to discuss in at least 30 characters.");
  if (scheduledCall && (!settings.stripe_enabled || item.price_minor !== 6000 || item.currency !== "USD" || item.tax_bps !== 0 || (item.tax_mode && item.tax_mode !== "none")))
    throw new HttpError(409, "Online payment is unavailable for this consultation.");
  if (!scheduledCall && b.call_slot_id)
    throw new HttpError(400, "This service does not use prepayment reservations.");
  if (item.kind === "digital" && (!b.accept_license || !item.license_text))
    throw new HttpError(400, "Please review and accept the product licence");
  const templates = check(
    await ctx.db.from("legal_templates").select("*").eq("approved", true),
  );
  if (
    item.kind === "service" &&
    item.agreement_required !== false &&
    !["nda", "contract"].every((k) => templates.some((t) => t.id === k))
  )
    throw new HttpError(409, "Service agreements are not available yet");
  const assets =
    item.kind === "digital"
      ? await allRows((from,to)=>ctx.db
            .from("project_files")
            .select("id,sha256")
            .eq("item_id", item.id)
            .eq("status", "approved").order("id").range(from,to))
      : [];
  if (item.kind === "digital" && !assets.length)
    throw new HttpError(409, "The downloadable files are not available yet");
  if (release && sha256(assets.map(f=>f.id+":"+f.sha256).sort().join("|"))!==release.ticket.digest)
    throw new HttpError(409,"Delivery files changed. Review the latest revision.");
  if(item.slug===HOURLY_SLUG){
    if(item.currency!=="USD"||item.kind!=="service"||!item.requires_quote||item.booking_required||!item.agreement_required||item.tax_bps||item.tax_mode!=="none")
      throw new HttpError(409,"Hourly engineering setup needs review before ordering.");
    item={...item,hourly_policy_version:"1",...(revision?{project_revision:revision,title:revision.target+" · "+revision.parent_reference}:{})};
  }
  const order = {
    // The order PK makes the first verified claim exclusive across accounts, even in a race.
    id: release?.ticket.item ?? randomUUID(),
    reference: `CAP-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`,
    client_id: ctx.user.id,
    client_email: ctx.user.email || "",
    item_id: item.id,
    item_snapshot: item,
    client_name: b.client_name,
    company: b.company,
    billing_address: b.billing_address,
    brief: b.brief,
    phone_e164: b.phone_e164,
    marketing_phone_consent: b.marketing_phone_consent,
    request_key: b.request_key,
    total_minor: totalFor(item.price_minor, item.tax_bps),
    currency: item.currency,
    status:
      item.kind === "digital" || item.agreement_required === false
        ? "awaiting_payment"
        : item.requires_quote
          ? "scoping"
          : "awaiting_agreement",
    accepted_terms:
      settings.terms + "\n\nREFUND POLICY\n" + settings.refund_policy,
    accepted_license: item.license_text,
    terms_sha256: sha256(settings.terms),
    privacy_sha256: sha256(settings.privacy),
    refund_sha256: sha256(settings.refund_policy),
    license_sha256: item.license_text ? sha256(item.license_text) : "",
  };
  const values = {
    company_name: settings.legal_name,
    company_address: settings.address,
    client_name: b.client_name,
    client_company: b.company || "Individual",
    client_address: b.billing_address,
    client_email: ctx.user.email || "Verified account email",
    effective_date: new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Dubai",
    }).format(new Date()),
    support_email: settings.contact_email,
    reference: order.reference,
    project_title: item.title,
    scope: item.scope,
    exclusions: item.exclusions,
    total: item.requires_quote ? "Pending proposal" : money(order.total_minor, item.currency),
    delivery_days: String(item.delivery_days),
    revisions: String(item.revision_limit),
    brief: b.brief,
  };
  const documents =
    item.kind === "service" && item.agreement_required !== false
      ? templates.map((t) => {
          const content = renderTemplate(t.body, values);
          return {
            kind: t.id,
            title: t.title,
            body: content,
            sha256: sha256(content),
          };
        })
      : [];
  const bundle = { p_order: order, p_documents: documents, p_files: assets.map((a) => a.id) };
  const saved = scheduledCall
    ? await ctx.db.rpc("create_call_order_bundle", { ...bundle, p_slot: b.call_slot_id })
    : await ctx.db.rpc("create_order_bundle", bundle);
  if (scheduledCall) callBookingConflict(saved.error);
  const orderId = check(saved);
  await issueInitialAgreements(ctx, orderId);
  return { id: orderId };
}
// Approved templates are filled from the frozen order, then exposed immediately.
// A custom quote's contract stays private until its final scope and price exist.
// Company signatures remain explicit and are never fabricated by automation.
async function issueInitialAgreements(ctx: Context, orderId: string) {
  const order = await getOrder(ctx, orderId);
  let query = ctx.db.from("order_documents").update({ status: "issued" })
    .eq("order_id", orderId).eq("version", 1).eq("status", "draft");
  if (order.item_snapshot.requires_quote) query = query.eq("kind", "nda");
  check(await query);
}
const fileColumns =
  "id,filename,size_bytes,sha256,status,version_label,created_at,review_note,uploaded_by";
export async function detail(ctx: Context, orderId: string) {
  const order = await getOrder(ctx, orderId);
  const [
    events,
    files,
    allDocuments,
    payments,
    entitlements,
    negotiationsResult,
    appointmentResult,
    supportResult,
  ] =
    await Promise.all([
      allRows((from, to) =>
        ctx.db
          .from("order_events")
          .select("*")
          .eq("order_id", orderId)
          .order("created_at")
          .order("id")
          .range(from, to),
      ),
      allRows((from, to) =>
        ctx.db
          .from("project_files")
          .select(fileColumns)
          .eq("order_id", orderId)
          .order("created_at")
          .order("id")
          .range(from, to),
      ),
      allRows((from, to) =>
        ctx.db
          .from("order_documents")
          .select("*")
          .eq("order_id", orderId)
          .order("version")
          .order("id")
          .range(from, to),
      ),
      allRows((from, to) =>
        ctx.db
          .from("payment_attempts")
          .select("id,provider,state,created_at,total_minor,currency,presentment_currency,presentment_minor,stripe_refunded_minor")
          .eq("order_id", orderId)
          .order("created_at")
          .order("id")
          .range(from, to),
      ),
      allRows((from, to) =>
        ctx.db
          .from("order_entitlements")
          .select("file_id")
          .eq("order_id", orderId)
          .order("file_id")
          .range(from, to),
      ),
      ctx.db
        .from("document_negotiation_events")
        .select("*")
        .eq("order_id", orderId)
        .order("created_at"),
      ctx.db
        .from("appointments")
        .select("*")
        .eq("order_id", orderId)
        .maybeSingle(),
      ctx.db
        .from("support_cases")
        .select("*")
        .eq("order_id", orderId)
        .order("created_at"),
    ]);
  const documents = allDocuments.filter(
    (d) => canManageOrders(ctx) || d.status !== "draft",
  );
  const signatures = await rowsForIds(
    documents.map((d) => d.id),
    (ids) =>
      allRows((from, to) =>
        ctx.db
          .from("document_signatures")
          .select("*")
          .in("document_id", ids)
          .order("id")
          .range(from, to),
      ),
  );
  const downloads =
    order.payment_status === "paid"
      ? await rowsForIds(
          entitlements.map((e) => e.file_id),
          (ids) =>
            allRows((from, to) =>
              ctx.db
                .from("project_files")
                .select(fileColumns)
                .in("id", ids)
                .eq("status", "approved")
                .order("id")
                .range(from, to),
            ),
        )
      : [];
  const project = projectOrder(order) ? readPlan(events) : undefined;
  const fileReviewIds=[...new Set([...files.map(f=>f.id),
    ...(order.payment_status==="paid"?entitlements.map(e=>e.file_id):[])])];
  const fileReviewHistory=await rowsForIds(fileReviewIds,
    ids=>allRows((from,to)=>ctx.db.from("project_file_reviews")
      .select("id,file_id,status,note,created_at").in("file_id",ids)
      .order("created_at").order("id").range(from,to)));
  const meetings = project ? check(await ctx.db.from("project_meetings")
    .select("id,order_id,starts_at,ends_at,meeting_url,status,created_at").eq("order_id",orderId)
    .eq("status","scheduled").gte("ends_at",new Date().toISOString()).order("starts_at")) : [];
  const canPlan = ctx.isAdmin && ["owner", "admin", "engineer"].includes(ctx.role || "");
  if (project?.completed.length && ctx.isAdmin && ["owner", "admin"].includes(ctx.role || "")) {
    const mail = check(await ctx.db.from("notification_outbox").select("id,status")
      .eq("order_id", orderId).eq("template_key", "checkpoint_reached"));
    for (const step of project.completed) {
      step.email = { ...checkpointEmail(order, step.title),
        status: mail.find(row => row.id === step.eventId)?.status || "draft" };
    }
  }
  return {
    order,
    hourly:hourlyOrder(order)?await hourlyView(ctx,{order_id:order.id}):undefined,
    callReservation: order.item_snapshot.slug===consultationSlug ? await selectedCall(ctx,orderId) : undefined,
    project,
    meetings,
    mailReady:ctx.isAdmin && emailReadiness().configured && emailReadiness().sendingEnabled,
    canPlan,
    events: events.map(e => e.kind==="hourly_work"&&order.client_id!==ctx.user.id&&!canManageFiles(ctx,true)
      ?{...e,detail:"Engineering time record updated.",findings:"",outcome:""}
      :["project_plan", "checkpoint", "checkpoint_feedback"].includes(e.kind) ? { ...e, outcome: "" } : e),
    hasParts: !!project&&(canPlan||!!check(await ctx.db.from("project_parts").select("order_id").eq("order_id",order.id).not("published_revision","is",null).maybeSingle())),
    revisions: await projectVersions(ctx,order),
    ownership:isPrivateDelivery(order) ? check(await ctx.db.from("commissioned_rights").select("statement,recorded_at").eq("order_id",order.id).maybeSingle()) : null,
    deliveryCheckHistory: await checklistHistory(ctx.db,orderId),
    fileReviewHistory,
    files,
    documents,
    signatures,
    payments,
    downloads,
    negotiations: check(negotiationsResult),
    appointment: check(appointmentResult),
    supportCases: check(supportResult),
    isAdmin: canManageOrders(ctx),
  };
}
