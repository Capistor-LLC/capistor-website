import type Stripe from "stripe";
import { stripe } from "./runtime.js";
import { HttpError } from "./policy.js";
import { checkoutCountries } from "./stripe-countries.js";
import type { Order } from "../src/commerce/types.js";
import { AED_PER_USD, canCheckoutInAed, usdMinorToAedMinor } from "../src/commerce/checkoutCurrency.js";

export type CheckoutOptions = {
  subtotal?: number;
  expiresAt?: number;
  presentment?: { aedMinor: number; usdMinor: number };
};

export async function taxReadiness() {
  const s = stripe();
  const [settings, registrations, codes] = await Promise.all([
    s.tax.settings.retrieve(),
    s.tax.registrations.list({ status: "active", limit: 100 }),
    s.taxCodes.list({ limit: 100 }),
  ]);
  return {
    active: settings.status === "active" && registrations.data.length > 0,
    settings_status: settings.status,
    registrations: registrations.data.map((r) => ({
      country: r.country,
      status: r.status,
    })),
    codes: codes.data.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
    })),
  };
}
export function checkoutParameters(
  order: Order,
  email: string,
  origin: string,
  rateId?: string,
  customerId?: string,
  offer?: CheckoutOptions,
): Stripe.Checkout.SessionCreateParams {
  const automatic = order.item_snapshot.tax_mode === "automatic",
    manual =
      order.item_snapshot.tax_mode === "manual" &&
      order.item_snapshot.tax_bps > 0;
  if (manual && !rateId) throw new HttpError(409, "Tax rate not configured");
  const charge = offer?.presentment;
  if (charge && (!canCheckoutInAed(order, charge.usdMinor) || charge.aedMinor !== usdMinorToAedMinor(charge.usdMinor) ||
    charge.usdMinor !== (offer.subtotal ?? order.total_minor))) {
    throw new HttpError(409, "AED checkout is unavailable for this order");
  }
  const invoiceCurrencyFields = charge ? [
    { name: "USD order balance", value: `USD ${(charge.usdMinor / 100).toFixed(2)}` },
    { name: "Conversion rate", value: `USD 1 = AED ${AED_PER_USD.toFixed(4)}` },
  ] : [];
  const metadata: Record<string, string> = charge
    ? { order_id: order.id, presentment_currency: "AED", contract_currency: "USD", contract_total_minor: String(charge.usdMinor) }
    : { order_id: order.id };
  return {
    mode: "payment",
    ...(offer?.expiresAt ? { expires_at: offer.expiresAt } : {}),
    // Timed, discounted and currency-selected checkouts settle by card or an eligible card wallet.
    ...(offer?.expiresAt || charge ? { payment_method_types: ["card" as const] } : {}),
    client_reference_id: order.id,
    ...(customerId ? {
      customer: customerId,
      customer_update: {address:'auto' as const,name:'auto' as const,...(automatic ? {shipping:'auto' as const} : {})},
      saved_payment_method_options: {payment_method_save:'enabled' as const},
    } : {customer_email: email,customer_creation: 'always' as const}),
    billing_address_collection: "required",
    phone_number_collection: { enabled: true },
    tax_id_collection: { enabled: true },
    // A Stripe price uses the reserved currency and amount without provider-side conversion.
    adaptive_pricing: { enabled: false },
    line_items: [
      {
        price_data: {
          currency: charge ? "aed" : order.currency.toLowerCase(),
          unit_amount: charge?.aedMinor ?? offer?.subtotal ??
            (manual ? order.item_snapshot.price_minor : order.total_minor),
          tax_behavior: automatic ? "inclusive" : "exclusive",
          product_data: {
            name: order.item_snapshot.title,
            description: order.reference,
            ...(automatic ? { tax_code: order.item_snapshot.tax_code } : {}),
          },
        },
        quantity: 1,
        ...(manual ? { tax_rates: [rateId!] } : {}),
      },
    ],
    automatic_tax: { enabled: automatic },
    ...(automatic
      ? {
          shipping_address_collection: { allowed_countries: checkoutCountries },
          custom_text: {
            shipping_address: {
              message:
                "For this digital/service order, enter the address where you will use the deliverable. This address supports tax calculation and wallet eligibility; no physical item will be shipped.",
            },
          },
        }
      : {}),
    invoice_creation: {
      enabled: true,
      invoice_data: {
        description: `Capistor order ${order.reference}`,
        metadata,
        custom_fields: [{ name: "Order reference", value: order.reference }, ...invoiceCurrencyFields],
      },
    },
    metadata,
    payment_intent_data: { metadata },
    success_url: `${origin}/portal/orders/${order.id}?payment=processing`,
    cancel_url: `${origin}/portal/orders/${order.id}`,
    // Dynamic payment methods lets Stripe show eligible cards, Apple Pay, Google Pay and Link.
  };
}
export async function createCheckout(
  order: Order,
  email: string,
  origin: string,
  attemptId: string,
  customerId?: string,
  offer?: CheckoutOptions,
) {
  const s = stripe();
  let rateId: string | undefined;
  if (order.item_snapshot.tax_mode === "automatic") {
    if (!order.item_snapshot.tax_code || !(await taxReadiness()).active)
      throw new HttpError(
        409,
        "Stripe Tax requires an active registration and a product tax classification before payment",
      );
  }
  if (
    order.item_snapshot.tax_mode === "manual" &&
    order.item_snapshot.tax_bps
  ) {
    const rate = await s.taxRates.create(
      {
        display_name: "Tax",
        percentage: order.item_snapshot.tax_bps / 100,
        inclusive: false,
      },
      {
        idempotencyKey: `tax-rate:${order.currency}:${order.item_snapshot.tax_bps}`,
      },
    );
    rateId = rate.id;
  }
  const params = checkoutParameters(order, email, origin, rateId, customerId, offer);
  // Identifier recommended by the Stripe agent integration guide; retained for API versions supporting it.
  const withIdentifier = {
    ...params,
    metadata: { ...params.metadata, attempt_id: attemptId },
    payment_intent_data: {
      ...params.payment_intent_data,
      metadata: { ...params.payment_intent_data?.metadata, attempt_id: attemptId },
    },
    integration_identifier: "capistor_checkout_hfrqmnvz",
  };
  return s.checkout.sessions.create(withIdentifier, {
    idempotencyKey: `checkout:${attemptId}`,
  });
}
