import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleContext } from "../src/i18n/locale.js";
import { CheckoutCurrencySelector } from "../src/commerce/CheckoutCurrencySelector.js";
import { PromotionField } from "../src/commerce/Coupons.js";
import { money } from "../src/commerce/types.js";
import { usdMinorToAedMinor } from "../src/commerce/checkoutCurrency.js";

const locale = (lang) => ({ lang, t: (source) => source });
const selector = (lang, available = true) => renderToStaticMarkup(createElement(
  LocaleContext.Provider,
  { value: locale(lang) },
  createElement(CheckoutCurrencySelector, {
    aedAvailable: available,
    usdTotalMinor: 12345,
    currency: "USD",
    setCurrency: () => undefined,
  }),
));

describe("Stripe checkout currency UI", () => {
  it("shows exact USD and fixed-rate AED totals with fee disclosure in English", () => {
    const html = selector("en");
    expect(html).toContain(money(12345, "USD"));
    expect(html).toContain(money(usdMinorToAedMinor(12345), "AED"));
    expect(html).toContain("USD 1 = AED 3.6725");
    expect(html).toContain("card issuer may charge additional fees");
    expect(html).toContain('value="USD"');
    expect(html).toContain('value="AED"');
  });

  it("localizes the choice and fee disclosure in Arabic", () => {
    const html = selector("ar");
    expect(html).toContain("اختر عملة الدفع عبر Stripe");
    expect(html).toContain("قد يفرض مُصدر بطاقتك رسوماً إضافية");
    expect(html).toContain("3.6725");
  });

  it("recomputes the coupon total in the selected Stripe currency", () => {
    const html = renderToStaticMarkup(createElement(
      LocaleContext.Provider,
      { value: locale("en") },
      createElement(PromotionField, {
        orderId: "fixture-order",
        busy: false,
        applied: { code: "FIXTURE", total_minor: 8000, discount_minor: 2000, currency: "USD" },
        onApplied: () => undefined,
        onDraftChange: () => undefined,
        checkoutCurrency: "AED",
      }),
    ));
    expect(html).toContain("Stripe total (AED)");
    expect(html).toContain(money(usdMinorToAedMinor(8000), "AED"));
    expect(html).toContain(money(usdMinorToAedMinor(2000), "AED"));
  });

  it("does not offer AED when the order is ineligible", () => {
    expect(selector("en", false)).toBe("");
  });
});
