import type { Dispatch, SetStateAction } from "react";
import { useLocale } from "../i18n/locale";
import { usdMinorToAedMinor, AED_PER_USD, type CheckoutCurrency } from "./checkoutCurrency";
import { money } from "./types";
import "./checkout-currency.css";

export function CheckoutCurrencySelector({
  aedAvailable,
  usdTotalMinor,
  currency,
  setCurrency,
  locked = false,
}: {
  aedAvailable: boolean;
  usdTotalMinor: number;
  currency: CheckoutCurrency;
  setCurrency: Dispatch<SetStateAction<CheckoutCurrency>>;
  locked?: boolean;
}) {
  const { lang } = useLocale();
  const text = (en: string, ar: string) => lang === "ar" ? ar : en;
  if (!aedAvailable) return null;
  const aedTotal = usdMinorToAedMinor(usdTotalMinor);

  return <fieldset className="checkout-currency-choice" dir={lang === "ar" ? "rtl" : "ltr"}>
    <legend>{text("Choose your Stripe checkout currency", "اختر عملة الدفع عبر Stripe")}</legend>
    <div className="checkout-currency-options">
      <label className={currency === "USD" ? "is-selected" : ""}>
        <input type="radio" name="stripe-checkout-currency" value="USD" checked={currency === "USD"} disabled={locked} onChange={() => setCurrency("USD")} />
        <span><strong>USD</strong><small>{text("Pay in US dollars", "الدفع بالدولار الأمريكي")}</small></span>
        <b dir="ltr">{money(usdTotalMinor, "USD")}</b>
      </label>
      <label className={currency === "AED" ? "is-selected" : ""}>
        <input type="radio" name="stripe-checkout-currency" value="AED" checked={currency === "AED"} disabled={locked} onChange={() => setCurrency("AED")} />
        <span><strong>AED</strong><small>{text("Pay in UAE dirhams", "الدفع بالدرهم الإماراتي")}</small></span>
        <b dir="ltr">{money(aedTotal, "AED")}</b>
      </label>
    </div>
    <p className="checkout-currency-note">
      {text(`The seller’s USD price is fixed. AED is calculated at exactly USD 1 = AED ${AED_PER_USD.toFixed(4)}. Your card issuer may charge additional fees.`, `سعر البائع بالدولار الأمريكي ثابت. يُحسب الدرهم بسعر ثابت قدره 1 دولار أمريكي = ${AED_PER_USD.toFixed(4)} درهم إماراتي. قد يفرض مُصدر بطاقتك رسوماً إضافية.`)}
    </p>
    {locked && <p className="checkout-currency-note" role="status">{text("An existing Stripe checkout is already in progress in this currency.", "توجد عملية دفع حالية عبر Stripe بهذه العملة.")}</p>}
  </fieldset>;
}
