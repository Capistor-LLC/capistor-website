import type { Order } from "./types.js";

export type CheckoutCurrency = "USD" | "AED";
export const AED_PER_USD = 3.6725;
export const MAX_STRIPE_MINOR = 99_999_999;

/** USD cents and UAE fils both use two decimal places. */
export function usdMinorToAedMinor(usdMinor: number) {
  return Math.floor((usdMinor * 1469 + 200) / 400);
}

type CheckoutOrder = Pick<Order, "currency" | "item_snapshot"> & Partial<Pick<Order, "total_minor">>;

export function canCheckoutInAed(order: CheckoutOrder, totalMinor = order.total_minor) {
  const { tax_mode, tax_bps } = order.item_snapshot;
  return order.currency === "USD" && tax_mode === "none" && !tax_bps &&
    typeof totalMinor === "number" && Number.isSafeInteger(totalMinor) && totalMinor >= 100 &&
    usdMinorToAedMinor(totalMinor) <= MAX_STRIPE_MINOR;
}
