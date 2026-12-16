import {eventProject} from "./event-project.js";
import {resolvePeriod} from "./session-review.js";
import {projectParts} from "./parts.js";
import {requestVersion} from "./project-versions.js";
import {companyLicence} from "./company-licence.js";
import { callCalendar, changeSelectedCall } from "./scheduling.js";
import { hourlyView, hourlyEstimate, hourlyAuthorize, hourlyTime, hourlyCompanionPair, hourlyCompanionHeartbeat } from "./hourly.js";
import { recordWebAnalytics, analyticsOverview } from "./analytics.js";
import { couponAdmin, couponCode, previewCoupon, saveCoupon } from "./coupons.js";
import { feedbackAdmin, orderFeedback, submitOrderFeedback } from "./feedback.js";
import { deliveryChecks, guideReport } from "./delivery-checks.js";
import { prepareRelease, releaseCheckout } from "./private-release.js";
import { deliveryGuide } from "./delivery-guide.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z, ZodError } from "zod";
import {printOrder,printEstimate,printAdmin} from "./printing.js";
import {manageEvents, readReport} from "./event-ledger.js";
import { authenticate, staffRole } from "./auth.js";
import { database, check } from "./runtime.js";
import { HttpError, id, text, csvCell, sha256 } from "./policy.js";
import { checkpointRequest, publishCheckpoint, respondToCheckpoint, scheduleProjectMeeting, projectSummaries } from "./checkpoints.js";
import { createOrder, detail, getOrder, event } from "./orders.js";
import { beginPayment, stripeWebhook, btcWebhook } from "./payments.js";
import { billingPortal } from "./billing.js";
import { prepareUpload, finishUpload, downloadFile, reviewFile } from "./files.js";
import {
  adminData,
  saveItem,
  saveSettings,
  saveTemplate,
  saveDocument,
  updateOrder,
  quoteOrder,
  confirmBank,
} from "./admin.js";
import { taxReadiness } from "./stripe-checkout.js";
import { verifyMailbox, listNotifications, sendNotification, approveCheckpointEmail } from "./notifications.js";
import { paymentMode, requestOriginAllowed } from "./environment.js";
import {
  addAvailability,
  setAvailability,
  availableSlots,
  bookAppointment,
  bootstrapOwner,
  createSupportCase,
  customerSummaries,
  listCalendar,
  listStaff,
  recordNegotiation,
  saveStaff,
  updateAppointment,
  updateSupportCase,
} from "./operations.js";

export const SIGNING_CONSENT =
  "I have read this complete document and agree to sign it electronically. I am authorised to sign for the named party. I understand that this signature applies only to the document version and SHA-256 fingerprint shown.";
const getActions = new Set([
  "catalog",
  "consultation-preview",
  "call-calendar",
  "orders",
  "order",
  "export",
  "admin",
  "tax",
  "item-files",
  "staff",
  "customers",
  "calendar",
  "available-slots",
  "notifications",
  "order-feedback",
  "staff-feedback",
  "staff-coupons",
  "site-analytics",
]);
async function readBody(req: IncomingMessage, max=1024*1024) {
  let size = 0;
  const parts: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new HttpError(413, "Request is too large");
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts);
}
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  const send = (status: number, data: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(data));
  };
  try {
    const url = new URL(req.url || "", "http://internal");
    const action = url.searchParams.get("action") || "catalog";
    const webhook = action === "stripe-webhook" || action === "btcpay-webhook";
    if (req.method !== (getActions.has(action) ? "GET" : "POST"))
      throw new HttpError(405, "Method not allowed");
    if (
      req.method === "POST" &&
      !webhook &&
      !requestOriginAllowed(req.headers.origin)
    )
      throw new HttpError(403, "Request origin is not allowed");
    if (webhook) {
      const raw = await readBody(req);
      if (action === "stripe-webhook")
        await stripeWebhook(
          database(),
          raw,
          req.headers["stripe-signature"] as string,
        );
      else
        await btcWebhook(database(), raw, req.headers["btcpay-sig"] as string);
      return send(200, { received: true });
    }
    if (action === "lock-guide") {
      const item=id.parse(url.searchParams.get("id"));
      res.setHeader("Set-Cookie","__Host-release-"+item+"=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
      return send(200,{ok:true});
    }
    if (action === "delivery-guide") {
      const guide=await deliveryGuide(await readBody(req), req.headers["cf-connecting-ip"]?.toString() || req.socket.remoteAddress);
      if(!guide.release)return send(200,guide);
      const [{cookie,model,step},checks]=await Promise.all([prepareRelease(guide),guideReport(guide.release.item)]);
      res.setHeader("Set-Cookie",cookie);
      return send(200,{...guide,checks,preview:{model,step}});
    }
    if (action === "track")
      return send(200, await recordWebAnalytics(database(), await readBody(req), req.headers["cf-connecting-ip"], req.headers["user-agent"]));
    if (action === "call-calendar") return send(200, await callCalendar(database(), url.searchParams.get("month")));
    if (action === "consultation-preview") {
      const rows = check(await database().from("availability_slots").select("starts_at,ends_at")
        .eq("status","open").gt("starts_at",new Date(Date.now()+900000).toISOString()).order("starts_at").limit(20));
      return send(200,rows.filter(s=>Date.parse(s.ends_at)-Date.parse(s.starts_at)===2700000).slice(0,3).map(s=>s.starts_at));
    }
    if (action === "catalog") {
      const db = database();
      const [items, business] = await Promise.all([
        db
          .from("shop_items")
          .select("*")
          .eq("published", true)
          .order("price_minor"),
        db.from("business_settings").select("*").eq("id", true).single(),
      ]);
      const b = check(business);
      const safe = { ...b };
      delete safe.updated_at;
      delete safe.id;
      if (!safe.license_redacted_confirmed) safe.license_url = "";
      if (!safe.legal_approved) {
        safe.terms = "";
        safe.privacy = "";
        safe.refund_policy = "";
      }
      if (paymentMode() === "test") {
        safe.bank_enabled = false;
        safe.btc_enabled = false;
      }
      return send(200, {
        items: check(items),
        business: safe,
        available: true,
        sandbox: paymentMode() === "test",
      });
    }
    if(action==="hourly-companion-heartbeat"){
      let companionBody:unknown;
      try{companionBody=JSON.parse((await readBody(req)).toString());}
      catch{throw new HttpError(400,"Invalid companion request.");}
      const answer=await hourlyCompanionHeartbeat(req.headers.authorization,companionBody);
      if(answer.capped||(companionBody as {reason_code?:string})?.reason_code==="end")res.setHeader("X-Capistor-Review","1");
      return send(200,answer);
    }
    if(action==="event-report"){
      const input=await readBody(req);
      if(input.length>512) throw new HttpError(400,"Invalid link");
      let report:unknown;
      try{report=JSON.parse(input.toString())}catch{throw new HttpError(400,"Invalid link")}
      const db=database();
      const requester=req.headers["cf-connecting-ip"]?.toString() || req.socket.remoteAddress || "unknown";
      const allowed=check(await db.rpc("consume_api_limit",{p_key:"event:"+sha256(requester),p_limit:90,p_seconds:60}));
      if(!allowed) throw new HttpError(429,"Too many requests. Please wait a minute.");
      return send(200,await readReport(report,db.storage));
    }
    if(action==="print-estimate")return send(200,await printEstimate(database(),await readBody(req,12000),req.headers["cf-connecting-ip"]?.toString()||"unknown"))
    const ctx = await authenticate(req.headers.authorization);
    if(action==="print-order")return send(200,await printOrder(ctx,await readBody(req,5100000)))
    const queryId = () => id.parse(url.searchParams.get("id"));
    const raw = req.method === "POST" ? await readBody(req) : null;
    let body: unknown = {};
    if (raw) {
      try {
        body = JSON.parse(raw.toString());
      } catch {
        throw new HttpError(400, "Invalid JSON");
      }
    }
    let result: unknown;
    switch (action) {
      case "print-admin": result=await printAdmin(ctx,body);break;
      case "event-project": {
        const answer=await eventProject(ctx,body);
        if(Buffer.isBuffer(answer)){
          res.setHeader("Content-Type","application/pdf");
          res.setHeader("Content-Disposition",'attachment; filename="project-document.pdf"');
          res.end(answer);
          return;
        }
        result=answer;break;
      }
      case "event-ledger": result=await manageEvents(ctx,body);break;
      case "hourly-review": result=await resolvePeriod(ctx,body);break;
      case "hourly": result=await hourlyView(ctx,body);break;
      case "hourly-estimate": result=await hourlyEstimate(ctx,body);break;
      case "hourly-authorize": result=await hourlyAuthorize(ctx,body);break;
      case "hourly-time":
        result=await hourlyTime(ctx,body);
        if((result as {capped:boolean}).capped||(body as {change:{reason_code?:string}}).change.reason_code==="end")res.setHeader("X-Capistor-Review","1");
        break;
      case "hourly-companion-pair": result=await hourlyCompanionPair(ctx,body);break;
      case "licence-challenge":
      case "company-licence":
        result=await companyLicence(ctx,body,action==="licence-challenge");
        break;
      case "delivery-checks":
      case "publish-delivery-checks":
        result=await deliveryChecks(ctx,body,action==="publish-delivery-checks");
        break;
      case "release-review":
      case "release-order":
        result=await releaseCheckout(ctx, req.headers.cookie, body, action==="release-order");
        break;
      case "verify-mailbox":
        result = await verifyMailbox(ctx);
        break;
      case "notifications":
        result = await listNotifications(ctx);
        break;
      case "send-notification":
        result = await sendNotification(ctx, z.object({id}).parse(body).id);
        break;
      case "orders":
        result = await projectSummaries(ctx, check(
          await ctx.db
            .from("client_orders")
            .select("*")
            .eq("client_id", ctx.user.id)
            .is("parent_project_id",null)
            .order("created_at", { ascending: false })
            .limit(200),
        ), false);
        break;
      case "order":
        result = await detail(ctx, queryId());
        break;
      case "project-parts":
        result=await projectParts(ctx,body);
        break;
      case "request-version":
        result=await requestVersion(ctx,body);
        break;
      case "create-order":
        result = await createOrder(ctx, body);
        break;
      case "bootstrap-owner":
        result = await bootstrapOwner(ctx);
        break;
      case "order-feedback":
        result = await orderFeedback(ctx, queryId());
        break;
      case "submit-order-feedback":
        result = await submitOrderFeedback(ctx, body);
        break;
      case "staff-feedback":
        result = await feedbackAdmin(ctx);
        break;
      case "staff-coupons":
        result = await couponAdmin(ctx);
        break;
      case "save-coupon":
        result = await saveCoupon(ctx, body);
        break;
      case "preview-coupon":
        result = await previewCoupon(ctx, body);
        break;
      case "payment": {
        const b = z
          .object({
            order_id: id,
            provider: z.enum(["stripe", "bank", "btcpay"]),
            checkout_currency: z.enum(["USD","AED"]).optional(),
            coupon: couponCode.optional(),
          })
          .parse(body);
        result = await beginPayment(ctx, b.order_id, b.provider, b.coupon, b.checkout_currency);
        break;
      }
      case "billing-portal":
        result = await billingPortal(ctx);
        break;
      case "upload":
        result = await prepareUpload(ctx, body);
        break;
      case "finish-upload":
        result = await finishUpload(
          ctx,
          z.object({ file_id: id }).parse(body).file_id,
        );
        break;
      case "download": {
        const b = z
          .object({ file_id: id, review: z.boolean().default(false), preview: z.boolean().default(false) })
          .parse(body);
        result = await downloadFile(ctx, b.file_id, b.review, b.preview);
        break;
      }
      case "sign": {
        const b = z
          .object({
            document_id: id,
            party: z.enum(["client", "company"]).optional(),
            name: text(150),
            sha256: z.string().regex(/^[a-f0-9]{64}$/),
            consent: z.literal(true),
          })
          .parse(body);
        const d = check(
          await ctx.db
            .from("order_documents")
            .select("*")
            .eq("id", b.document_id)
            .single(),
        );
        const signingOrder = await getOrder(ctx, d.order_id);
        const party = b.party || (ctx.isAdmin ? "company" : "client");
        if (party === "client" && signingOrder.client_id !== ctx.user.id)
          throw new HttpError(403, "Only the customer on this order can sign as client");
        if (party === "company")
          staffRole(ctx, ["owner", "admin", "sales"]);
        check(
          await ctx.db.rpc("sign_order_document", {
            p_document: b.document_id,
            p_user: ctx.user.id,
            p_name: b.name,
            p_email: ctx.user.email,
            p_party: party,
            p_hash: b.sha256,
            p_consent: SIGNING_CONSENT,
          }),
        );
        result = { ok: true };
        break;
      }
      case "project-meeting":
      case "checkpoint-feedback": {
        const {order_id,...input} = z.object({order_id:id}).passthrough().parse(body);
        const order = await getOrder(ctx,order_id);
        result = action==="project-meeting" ? await scheduleProjectMeeting(ctx,order,input) : await respondToCheckpoint(ctx,order,input);
        break;
      }
      case "checkpoint": {
        const input = checkpointRequest.parse(body);
        result = await publishCheckpoint(ctx, await getOrder(ctx, input.order_id), input);
        break;
      }
      case "approve-checkpoint-email":
        result = await approveCheckpointEmail(ctx, z.object({ order_id: id, event_id: id }).parse(body));
        break;
      case "message": {
        const b = z.object({ order_id: id, message: text(10000) }).parse(body);
        const o = await getOrder(ctx, b.order_id);
        if (o.status === "cancelled")
          throw new HttpError(409, "Order is closed");
        await event(
          ctx,
          b.order_id,
          "message",
          ctx.isAdmin ? "Message from Capistor" : "Message from client",
          b.message,
        );
        result = { ok: true };
        break;
      }
      case "export": {
        const data = await detail(ctx, queryId());
        const format = url.searchParams.get("format");
        res.statusCode = 200;
        if (format === "csv") {
          res.setHeader("Content-Type", "text/csv; charset=utf-8");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="${data.order.reference}-history.csv"`,
          );
          res.end(
            [
              ["Date (UTC)", "Kind", "Title", "Detail", "Findings", "Outcome"],
              ...data.events.map((e) => [
                e.created_at,
                e.kind,
                e.title,
                e.detail,
                e.findings,
                e.outcome,
              ]),
            ]
              .map((row) => row.map(csvCell).join(","))
              .join("\r\n"),
          );
        } else {
          res.setHeader("Content-Type", "application/json");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="${data.order.reference}-record.json"`,
          );
          res.end(
            JSON.stringify(
              { exported_at: new Date().toISOString(), ...data },
              null,
              2,
            ),
          );
        }
        return;
      }
      case "rebuild": {
        staffRole(ctx, ["owner", "admin", "editor"]);
        const hook = process.env.CLOUDFLARE_DEPLOY_HOOK || process.env.VERCEL_DEPLOY_HOOK;
        if (!hook) {
          result = { configured: false };
          break;
        }
        const target = new URL(hook);
        if (
          !((target.origin === "https://api.vercel.com" && target.pathname.startsWith("/v1/integrations/deploy/")) ||
            (target.origin === "https://api.cloudflare.com" && /^\/client\/v4\/pages\/webhooks\/deploy_hooks\//.test(target.pathname)) ||
            (target.origin === "https://api.cloudflare.com" && /^\/client\/v4\/accounts\/[a-f0-9]+\/builds\/triggers\//.test(target.pathname)))
        )
          throw new HttpError(
            503,
            "The rebuild hook is not configured correctly",
          );
        const allowed = check(
          await ctx.db.rpc("consume_api_limit", {
            p_key: "site-rebuild",
            p_limit: 6,
            p_seconds: 3600,
          }),
        );
        if (!allowed)
          throw new HttpError(
            429,
            "A rebuild was already requested recently. Your content is saved; try rebuilding later.",
          );
        const response = await fetch(target, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok)
          throw new HttpError(
            502,
            "Content is saved, but rebuilding public HTML failed",
          );
        result = { configured: true };
        break;
      }
      case "site-analytics":
        result = await analyticsOverview(ctx);
        break;
      case "admin":
        result = await adminData(ctx);
        break;
      case "staff":
        result = await listStaff(ctx);
        break;
      case "save-staff":
        result = await saveStaff(ctx, body);
        break;
      case "customers":
        result = await customerSummaries(ctx);
        break;
      case "negotiation":
        result = await recordNegotiation(ctx, body);
        break;
      case "calendar":
        result = await listCalendar(ctx, url.searchParams.get("month"));
        break;
      case "add-availability":
        result = await addAvailability(ctx, body);
        break;
      case "set-availability":
        result = await setAvailability(ctx, body);
        break;
      case "choose-call-slot":
        result = await changeSelectedCall(ctx, body);
        break;
      case "available-slots":
        result = await availableSlots(ctx, queryId());
        break;
      case "book-appointment":
        result = await bookAppointment(ctx, body);
        break;
      case "update-appointment":
        result = await updateAppointment(ctx, body);
        break;
      case "support-case":
        result = await createSupportCase(ctx, body);
        break;
      case "update-support-case":
        result = await updateSupportCase(ctx, body);
        break;
      case "tax":
        staffRole(ctx, ["owner", "admin"]);
        result = await taxReadiness();
        break;
      case "save-item":
        result = await saveItem(ctx, body);
        break;
      case "save-settings":
        result = await saveSettings(ctx, body);
        break;
      case "save-template":
        result = await saveTemplate(ctx, body);
        break;
      case "save-document":
        result = await saveDocument(ctx, body);
        break;
      case "update-order":
        result = await updateOrder(ctx, body);
        break;
      case "quote":
        result = await quoteOrder(ctx, body);
        break;
      case "confirm-bank":
        result = await confirmBank(ctx, body);
        break;
      case "item-files":
        staffRole(ctx, ["owner", "admin", "editor", "engineer"]);
        result = check(
          await ctx.db
            .from("project_files")
            .select(
              "id,filename,size_bytes,sha256,status,version_label,created_at,review_note,uploaded_by",
            )
            .eq("item_id", queryId())
            .order("created_at"),
        );
        break;
      case "review-file":
        result = await reviewFile(ctx, body);
        break;
      default:
        throw new HttpError(404, "Endpoint not found");
    }
    send(200, result);
  } catch (error) {
    if (error instanceof ZodError)
      return send(400, {
        error: error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      });
    if (error instanceof HttpError)
      return send(error.status, { error: error.message });
    console.error(
      "Commerce request failed",
      error instanceof Error ? error.name : "Unknown",
    );
    send(500, {
      error:
        "We could not complete this request. Please try again or contact Capistor with your order reference.",
    });
  }
}
