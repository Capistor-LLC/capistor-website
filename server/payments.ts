import { callBookingConflict, callPaymentOptions, prepareConfirmedCall } from "./scheduling.js";
import { consultationSlug } from "../src/commerce/consultation.js";
import { dispatchDigitalDeliveryEmail } from "./notifications.js";
import type { Context } from "./auth.js";
import { hourlyPaymentReady } from "./hourly.js";
import type Stripe from "stripe";
import { getOrder, agreementsReady, event } from "./orders.js";
import { check, env, stripe, btcRequest } from "./runtime.js";
import { HttpError, readyForPayment, verifyHmac } from "./policy.js";
import { couponFailure } from "./coupons.js";
import { createCheckout } from "./stripe-checkout.js";
import { canCheckoutInAed, type CheckoutCurrency } from "../src/commerce/checkoutCurrency.js";
import { billingCustomer } from "./billing.js";
import { prepareBankFallback } from "./bank-fallback.js";
import {
  appOrigin,
  assertPaymentEnvironment,
  paymentMode,
} from "./environment.js";
export async function beginPayment(
  ctx: Context,
  orderId: string,
  provider: string,
  coupon?: string,
  checkoutCurrency?: CheckoutCurrency,
): Promise<
  | { url: string }
  | {
      bank: Record<string, string>;
      reference: string;
      total_minor: number;
      currency: string;
    }
> {
  assertPaymentEnvironment(provider);
  const order = await getOrder(ctx, orderId);
  if (ctx.user.id !== order.client_id)
    throw new HttpError(403, "Only the client can start payment");
  const printing=order.item_snapshot.print
  if(printing && (provider!=="stripe"||order.currency!=="AED"||order.total_minor!==printing.quote.total||printing.until<=Date.now()))
    throw new HttpError(409,"This print reservation requires an active AED card checkout. Refresh your printing quote if it expired.")
  readyForPayment(order, await agreementsReady(ctx, orderId));
  await hourlyPaymentReady(ctx,order);
  const scheduledCall = order.item_snapshot.slug === consultationSlug;
  if (scheduledCall && provider !== "stripe")
    throw new HttpError(409, "Pay through Stripe to confirm the reserved consultation time.");
  if (order.item_snapshot.booking_required && !scheduledCall) {
    const slots = check(await ctx.db.from("availability_slots").select("id")
      .eq("status", "open").gte("starts_at", new Date().toISOString()).limit(1));
    if (!slots.length) throw new HttpError(409,
      "No consultation times are currently available. Please contact Capistor before paying.");
  }
  const settings = check(
    await ctx.db.from("business_settings").select("*").eq("id", true).single(),
  );
  const enabled: Record<string, boolean> = {
    stripe: settings.stripe_enabled,
    bank: settings.bank_enabled,
    btcpay: settings.btc_enabled,
  };
  if (!enabled[provider])
    throw new HttpError(409, "This payment option is not available");
  if (order.item_snapshot.tax_mode === "automatic" && provider !== "stripe")
    throw new HttpError(
      409,
      "This order uses Stripe Tax. Please pay through Stripe.",
    );
  if (coupon && (provider !== "stripe" || !ctx.user.email_confirmed_at))
    throw new HttpError(403, "A verified account and Stripe checkout are required for promotion codes");
  if (checkoutCurrency && (provider !== "stripe" || order.currency !== "USD"))
    throw new HttpError(409, "This order cannot change its checkout currency.");
  if (checkoutCurrency === "AED" && !canCheckoutInAed(order, coupon ? 100 : order.total_minor))
    throw new HttpError(409, "AED checkout is unavailable for this order");
  if (provider === "bank") {
    const bank = JSON.parse(env("BANK_DETAILS_JSON"));
    if (!bank.account_holder || !bank.iban || !bank.bic)
      throw new HttpError(503, "Bank payment instructions are not configured");
    await prepareBankFallback(ctx, orderId);
    const attempt = check(
      await ctx.db.rpc("reserve_payment", {
        p_order: orderId,
        p_provider: "bank",
      }),
    );
    await event(
      ctx,
      orderId,
      "payment",
      "Bank transfer instructions requested",
      "Use the exact order reference. Uploading a receipt does not confirm payment.",
    );
    return {
      bank,
      reference: order.reference,
      total_minor: attempt.total_minor,
      currency: attempt.currency,
    };
  }
  if (coupon) {
    const allowed = check(await ctx.db.rpc("consume_api_limit", {
      p_key: "coupon:" + ctx.user.id, p_limit: 20, p_seconds: 600,
    }));
    if (!allowed) throw new HttpError(429, "Too many code checks. Please try again later.");
  }
  let existingSession: Stripe.Checkout.Session | undefined;
  if (provider === "stripe" && (coupon || checkoutCurrency)) {
    const active = check(await ctx.db.from("payment_attempts").select("id,external_id,currency,presentment_currency")
      .eq("order_id", orderId).eq("provider", "stripe").eq("state", "pending").maybeSingle());
    if (active?.external_id && (coupon || (active.presentment_currency || active.currency) !== checkoutCurrency)) {
      existingSession = await stripe().checkout.sessions.retrieve(active.external_id);
      if (existingSession.status === "expired") await expireAttempt(ctx.db, active.id, existingSession.id);
    }
  }
  if(printing && printing.until<Date.now()+1860000){
   const attempt=check(await ctx.db.from("payment_attempts").select("external_id").eq("order_id",orderId).eq("state","pending").eq("provider","stripe").maybeSingle())
   if(!attempt?.external_id)throw new HttpError(409,"Please start a new print quote. The checkout window has closed.")
  }
  const reservation = provider === "stripe"
    ? await ctx.db.rpc("reserve_stripe_checkout", {
      p_order: orderId, p_client: ctx.user.id, p_email: ctx.user.email,
      p_code: coupon ?? null, p_currency: checkoutCurrency ?? null,
    })
    : await ctx.db.rpc("reserve_payment", { p_order: orderId, p_provider: provider });
  if (reservation.error?.message === "Checkout currency already locked")
    throw new HttpError(409, "Checkout is already open in another currency. Continue in that currency or choose again after it expires.");
  if (reservation.error?.message === "AED checkout is unavailable for this order")
    throw new HttpError(409, reservation.error.message);
  if (scheduledCall) callBookingConflict(reservation.error);
  if (coupon && reservation.error) couponFailure(reservation.error);
  const attempt = check(reservation);
  if (attempt.checkout_url) {
    if (provider === "stripe") {
      const previous = existingSession && existingSession.id === attempt.external_id
        ? existingSession : await stripe().checkout.sessions.retrieve(attempt.external_id);
      if (previous.status === "expired") {
        check(
          await ctx.db
            .from("payment_attempts")
            .update({ state: "expired" })
            .eq("id", attempt.id)
            .eq("state", "pending"),
        );
        return beginPayment(ctx, orderId, provider, coupon, checkoutCurrency);
      }
    }
    return { url: attempt.checkout_url };
  }
  if (
    !attempt.external_id &&
    Date.now() - Date.parse(attempt.created_at) > 23 * 60 * 60 * 1000
  )
    throw new HttpError(
      409,
      "An earlier payment request needs reconciliation before retrying. Contact Capistor.",
    );
  if (
    provider === "btcpay" &&
    Date.now() - Date.parse(attempt.created_at) > 30000
  )
    throw new HttpError(
      409,
      "This Bitcoin invoice requires reconciliation. Please contact Capistor.",
    );
  let externalId: string, url: string;
  if (provider === "stripe") {
    const subtotal = attempt.coupon_subtotal_minor as number | null | undefined;
    const presentment = attempt.presentment_currency === "AED"
      ? { aedMinor: attempt.presentment_minor as number, usdMinor: attempt.total_minor as number }
      : undefined;
    const callOptions = scheduledCall ? await callPaymentOptions(ctx.db, attempt.id) : null;
    const expiresAt = printing ? Math.floor(printing.until / 1000) : callOptions?.expiresAt ?? Math.floor(Date.parse(attempt.created_at) / 1000) + 7200;
    if ((subtotal || callOptions) && expiresAt < Date.now() / 1000 + 1800)
      throw new HttpError(409, scheduledCall
        ? "The existing consultation checkout is awaiting reconciliation. Check your order again shortly or use Support."
        : "This promotion checkout needs review. Contact Capistor with your order reference.");
    const session = await createCheckout(
      order,
      ctx.user.email!,
      appOrigin(),
      attempt.id,
      await billingCustomer(ctx),
      subtotal || callOptions || presentment || printing ? {
        subtotal: subtotal ?? undefined,
        expiresAt: subtotal || callOptions || printing ? expiresAt : undefined,
        presentment,
      } : undefined,
    );
    if (!session.url) throw new HttpError(502, "Checkout could not be created");
    externalId = session.id;
    url = session.url;
  } else {
    const claim = check(
      await ctx.db
        .from("payment_attempts")
        .update({ state: "creating" })
        .eq("id", attempt.id)
        .eq("state", "created")
        .select("id")
        .maybeSingle(),
    );
    if (!claim)
      throw new HttpError(
        409,
        "The Bitcoin invoice is being created or requires reconciliation.",
      );
    const invoice = await btcRequest(
      `/api/v1/stores/${encodeURIComponent(env("BTCPAY_STORE_ID"))}/invoices`,
      "POST",
      {
        amount: (order.total_minor / 100).toFixed(2),
        currency: order.currency,
        metadata: { orderId: orderId, orderReference: order.reference },
        checkout: {
          redirectURL: `${appOrigin()}/portal/orders/${orderId}`,
          redirectAutomatically: false,
        },
      },
    );
    externalId = invoice.id;
    url = invoice.checkoutLink;
    if (
      typeof externalId !== "string" ||
      typeof url !== "string" ||
      new URL(url).protocol !== "https:"
    )
      throw new HttpError(502, "Invalid invoice response");
  }
  const bound = check(
    await ctx.db
      .from("payment_attempts")
      .update({ external_id: externalId, checkout_url: url, state: "pending" })
      .eq("id", attempt.id)
      .is("external_id", null)
      .in("state", ["created", "creating", "pending"])
      .select("id").maybeSingle(),
  );
  if (!bound) {
    const linked = check(await ctx.db.from("payment_attempts").select("external_id,checkout_url,state")
      .eq("id", attempt.id).maybeSingle());
    if (linked?.state === "pending" && linked.external_id === externalId && linked.checkout_url)
      return { url: linked.checkout_url };
    throw new HttpError(409, "The checkout state changed. Refresh the order before retrying.");
  }
  await event(
    ctx,
    orderId,
    "payment",
    "Payment session created",
    `${provider}. Payment is confirmed only after provider verification.`,
  );
  return { url };
}

async function expireAttempt(db: Context["db"], id: string, sessionId: string) {
  check(await db.from("payment_attempts").update({ state: "expired" })
    .eq("id", id).eq("provider", "stripe").eq("external_id", sessionId).eq("state", "pending"));
}

export async function reconcileCouponCheckouts(db: Context["db"]) {
  if (paymentMode() !== "live") return;
  const rows = check(await db.from("payment_attempts").select("id,external_id")
    .eq("provider", "stripe").eq("state", "pending").not("coupon_id", "is", null)
    .not("external_id", "is", null)
    .lte("created_at", new Date(Date.now() - 7200000).toISOString())
    .order("created_at").limit(20));
  for (const attempt of rows) {
    try {
      const session = await stripe().checkout.sessions.retrieve(attempt.external_id);
      if (session.status === "expired") await expireAttempt(db, attempt.id, session.id);
      else if (session.payment_status === "paid")
        await settleStripeSession(db, session, "reconciled:" + session.id);
    } catch { console.warn("Promotion checkout requires reconciliation"); }
  }
}

export async function reconcileCallCheckouts(db: Context["db"]) {
  if (paymentMode() !== "live") return;
  const reservations = check(await db.from("call_reservations").select("payment_attempt_id,order_id")
    .eq("state","checkout").lte("expires_at",new Date().toISOString()).gt("ends_at",new Date().toISOString())
    .order("expires_at").limit(50));
  if (!reservations.length) return;
  const attempts = check(await db.from("payment_attempts").select("id,external_id,state")
    .in("id",reservations.map(reservation => reservation.payment_attempt_id))
    .eq("provider","stripe").eq("state","pending").not("external_id","is",null).limit(20));
  for (const attempt of attempts) {
    try {
      const session = await stripe().checkout.sessions.retrieve(attempt.external_id,{expand:["invoice"]});
      if (session.status === "expired") await expireAttempt(db,attempt.id,session.id);
      else if (session.payment_status === "paid")
        await settleStripeSession(db,session,"call-reconciled:" + session.id);
    } catch { console.warn("Consultation checkout requires reconciliation"); }
  }
}

async function settleStripeSession(
  db: Context["db"],
  session: Stripe.Checkout.Session,
  eventId: string,
) {
  const attemptId = session.metadata?.attempt_id;
  if (!attemptId || session.payment_status !== "paid") return;
  const orderId = session.metadata?.order_id;
  const identity =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!orderId || session.client_reference_id !== orderId || !identity)
    throw new HttpError(400, "Payment reference mismatch");
  if (session.metadata?.presentment_currency === "AED" && session.invoice && typeof session.invoice !== "string" &&
    (session.invoice.currency !== "aed" || session.invoice.total !== session.amount_total))
    throw new HttpError(400, "Stripe invoice amount or currency mismatch");
  const invoice =
    session.invoice && typeof session.invoice !== "string"
      ? {
          id: session.invoice.id,
          url: session.invoice.hosted_invoice_url,
          pdf: session.invoice.invoice_pdf,
          tax_minor: session.total_details?.amount_tax,
          currency: session.invoice.currency,
        }
      : null;
  check(
    await db.rpc("settle_order", {
      p_order: orderId,
      p_provider: "stripe",
      p_event: eventId,
      p_identity: identity,
      p_amount: session.amount_total,
      p_currency: session.currency?.toUpperCase(),
      p_attempt: attemptId,
      p_external_id: session.id,
      p_invoice: invoice,
    }),
  );
  await dispatchDigitalDeliveryEmail(db, orderId);
  // Settlement has already secured the calendar in the database. Meeting room
  // provisioning is idempotent and can be retried without changing payment.
  try { await prepareConfirmedCall(db,orderId); }
  catch { console.warn("Booked consultation room needs provisioning"); }
}

export async function stripeWebhook(
  db: Context["db"],
  raw: Buffer,
  sig: string | undefined,
) {
  if (!sig) throw new HttpError(400, "Missing signature");
  let notification;
  try {
    notification = await stripe().webhooks.constructEventAsync(
      raw,
      sig,
      env("STRIPE_WEBHOOK_SECRET"),
    );
  } catch {
    throw new HttpError(400, "Invalid webhook signature");
  }
  if (notification.livemode !== (paymentMode() === "live"))
    throw new HttpError(400, "Wrong Stripe environment");
  const object = notification.data.object;
  if (
    notification.type === "checkout.session.completed" ||
    notification.type === "checkout.session.async_payment_succeeded"
  ) {
    const incoming = object as { id: string };
    const session = await stripe().checkout.sessions.retrieve(incoming.id, {
      expand: ["invoice"],
    });
    await settleStripeSession(db, session, notification.id);
  }
  if (notification.type === "checkout.session.expired") {
    const session = object as Stripe.Checkout.Session;
    const { attempt_id: attemptId, order_id: orderId } = session.metadata || {};
    if (session.status === "expired" && session.payment_status !== "paid" && attemptId && orderId && session.client_reference_id === orderId)
      check(await db.rpc("expire_stripe_checkout", {
        p_order: orderId,
        p_attempt: attemptId,
        p_external_id: session.id,
        p_amount: session.amount_total,
        p_currency: session.currency,
      }));
  }
  if (notification.type === "invoice.paid") {
    const invoice = await stripe().invoices.retrieve(
      (object as { id: string }).id,
    );
    const orderId = invoice.metadata?.order_id;
    if (orderId) {
      const attempts = check(
        await db
          .from("payment_attempts")
          .select("*")
          .eq("order_id", orderId)
          .eq("provider", "stripe"),
      );
      for (const a of attempts) {
        if (!a.external_id) continue;
        const session = await stripe().checkout.sessions.retrieve(
          a.external_id,
          { expand: ["invoice"] },
        );
        if (
          (typeof session.invoice === "string"
            ? session.invoice
            : session.invoice?.id) !== invoice.id
        )
          continue;
        await settleStripeSession(db, session, notification.id);
        break;
      }
    }
  }
  if (
    notification.type === "charge.refunded" ||
    notification.type === "charge.dispute.created"
  ) {
    const isDispute = notification.type === "charge.dispute.created";
    const obj = object as {
      id: string;
      charge?: string;
      payment_intent?: string;
      amount_refunded?: number;
      amount?: number;
    };
    const charge = isDispute
      ? await stripe().charges.retrieve(String(obj.charge))
      : await stripe().charges.retrieve(obj.id);
    if (!charge.payment_intent) return;
    const pi = await stripe().paymentIntents.retrieve(
      typeof charge.payment_intent === "string"
        ? charge.payment_intent
        : charge.payment_intent.id,
    );
    const { order_id: orderId, attempt_id: attemptId } = pi.metadata;
    if (!orderId || !attemptId) return;
    if (charge.currency !== pi.currency)
      throw new HttpError(400, "Payment reversal currency mismatch");
    check(
      await db.rpc("record_stripe_reversal", {
        p_order: orderId,
        p_attempt: attemptId,
        p_identity: pi.id,
        p_event: notification.id,
        p_charge_minor: charge.amount,
        p_currency: charge.currency.toUpperCase(),
        p_refunded_minor: charge.amount_refunded,
        p_disputed: isDispute,
      }),
    );
  }
}
export async function btcWebhook(
  db: Context["db"],
  raw: Buffer,
  sig: string | undefined,
) {
  assertPaymentEnvironment("btcpay");
  if (!verifyHmac(raw, sig, env("BTCPAY_WEBHOOK_SECRET")))
    throw new HttpError(400, "Invalid webhook signature");
  const n = JSON.parse(raw.toString());
  if (n.type !== "InvoiceSettled") return;
  if (
    typeof n.invoiceId !== "string" ||
    typeof n.deliveryId !== "string" ||
    n.storeId !== env("BTCPAY_STORE_ID")
  )
    throw new HttpError(400, "Invalid invoice notification");
  const attempt = check(
    await db
      .from("payment_attempts")
      .select("*")
      .eq("provider", "btcpay")
      .eq("external_id", n.invoiceId)
      .maybeSingle(),
  );
  if (!attempt) throw new HttpError(503, "Invoice not registered yet");
  const invoice = await btcRequest(
    `/api/v1/stores/${encodeURIComponent(env("BTCPAY_STORE_ID"))}/invoices/${encodeURIComponent(n.invoiceId)}`,
  );
  if (
    invoice.status !== "Settled" ||
    (invoice.additionalStatus && invoice.additionalStatus !== "None") ||
    invoice.metadata?.orderId !== attempt.order_id
  )
    throw new HttpError(409, "Invoice requires manual reconciliation");
  const amount = Number(invoice.amount);
  if (!Number.isFinite(amount))
    throw new HttpError(400, "Invalid invoice amount");
  check(
    await db.rpc("settle_order", {
      p_order: attempt.order_id,
      p_provider: "btcpay",
      p_event: n.invoiceId,
      p_identity: n.invoiceId,
      p_amount: Math.round(amount * 100),
      p_currency: invoice.currency,
      p_attempt: attempt.id,
      p_external_id: n.invoiceId,
    }),
  );
}
