import { useEffect, useState, type FormEvent } from "react";
import { useCopy } from "../i18n/locale";
import { api } from "./api";
import { money } from "./types";
import { useLocale } from "../i18n/locale";
import { usdMinorToAedMinor, type CheckoutCurrency } from "./checkoutCurrency";

export type AppliedPromotion = {
  code: string;
  total_minor: number;
  discount_minor: number;
  currency: string;
};
export function PromotionField({ orderId, busy, applied, onApplied, onDraftChange, checkoutCurrency = "USD" }: {
  orderId: string;
  busy: boolean;
  applied: AppliedPromotion | null;
  onApplied: (value: AppliedPromotion | null) => void;
  onDraftChange: (value: boolean) => void;
  checkoutCurrency?: CheckoutCurrency;
}) {
  const tr = useCopy();
  const { lang } = useLocale();
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecking(true);
    setError("");
    try {
      onApplied(await api<AppliedPromotion>("preview-coupon", { order_id: orderId, code }));
      onDraftChange(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }

  return <div className="promotion-field">
    {applied ? <div role="status">
      {(() => {
        const displayCurrency = checkoutCurrency === "AED" && applied.currency === "USD" ? "AED" : applied.currency;
        const displayAmount = (amount: number) => displayCurrency === "AED" && applied.currency === "USD" ? usdMinorToAedMinor(amount) : amount;
        return <>
          <p><strong>{applied.code}</strong> · {money(displayAmount(applied.discount_minor), displayCurrency)} {tr("off the subtotal")}</p>
          <p>{checkoutCurrency === "AED" && applied.currency === "USD" ? (lang === "ar" ? "إجمالي الدفع بالدرهم" : "Stripe total (AED)") : tr("Stripe total")} <strong>{money(displayAmount(applied.total_minor), displayCurrency)}</strong></p>
        </>;
      })()}
      <button type="button" className="small-button" disabled={busy} onClick={() => { setCode(""); onDraftChange(false); onApplied(null); }}>{tr("Remove code")}</button>
    </div> : <form className="stack-form" onSubmit={apply}>
      <label>{tr("Promotion code (optional)")}
        <input autoComplete="off" autoCapitalize="characters" name="coupon" value={code}
          maxLength={32} minLength={3} required disabled={busy || checking}
          onChange={event => { setCode(event.target.value); onDraftChange(!!event.target.value.trim()); setError(""); }} />
      </label>
      <button type="submit" className="small-button" disabled={busy || checking || code.trim().length < 3}>
        {tr(checking ? "Checking code…" : "Apply code")}
      </button>
    </form>}
    <p className="micro">{tr("Apply your code to check the discounted total before continuing to Stripe.")}</p>
    {error && <p role="alert">{tr(error)}</p>}
  </div>;
}

type Coupon = {
  id: string; code: string; kind: "percent" | "fixed_usd"; value: number; enabled: boolean;
  total_limit: number | null; per_customer_limit: number | null; minimum_minor: number;
  starts_at: string | null; ends_at: string | null; item_id: string | null; customer_email: string | null;
};
type CouponData = {
  coupons: Coupon[];
  items: { id: string; title: string }[];
  recentAttempts: {
    id: string; coupon_id: string; state: string; total_minor: number; discount_minor: number; currency: string;
    client_orders: { reference: string; client_name: string };
  }[];
};

export function StaffCoupons() {
  const tr = useCopy();
  const [data, setData] = useState<CouponData>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<Coupon["kind"]>("percent");

  const load = async () => setData(await api<CouponData>("staff-coupons"));
  useEffect(() => { void load().catch(error => setError(error.message)); }, []);

  async function save(body: unknown, form?: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      await api("save-coupon", body);
      form?.reset();
      setKind("percent");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? "").trim();
    const localTimestamp = (key: string) => field(key) ? new Date(field(key)).toISOString() : null;
    void save({
      code: field("code"), kind,
      value: Math.round(Number(field("value")) * (kind === "percent" ? 1 : 100)),
      minimum_minor: Math.round(Number(field("minimum")) * 100),
      starts_at: localTimestamp("starts"),
      ends_at: localTimestamp("ends"),
      total_limit: Number(field("total_limit")) || null,
      per_customer_limit: Number(field("per_customer_limit")) || null,
      item_id: field("item") || null,
      customer_email: field("email") || null,
    }, event.currentTarget);
  }

  return <section className="panel">
    <h2>{tr("Promotion codes")}</h2>
    <form className="stack-form" onSubmit={create}>
      <div className="feedback-detail-grid">
        <label>{tr("Code")}<input name="code" minLength={3} maxLength={32} required /></label>
        <label>{tr("Discount type")}<select value={kind} onChange={event => setKind(event.target.value as Coupon["kind"])}>
          <option value="percent">{tr("Percentage")}</option>
          <option value="fixed_usd">{tr("Fixed amount in USD")}</option>
        </select></label>
        <label>{tr("Value")}<input type="number" name="value" required
          min={kind === "percent" ? 1 : 0.01} max={kind === "percent" ? 99 : 1000000}
          step={kind === "percent" ? "1" : "0.01"} /></label>
        <label>{tr("Only this service or product")}<select name="item">
          <option value="">{tr("All eligible items")}</option>
          {data?.items.map(item => <option key={item.id} value={item.id}>{tr(item.title)}</option>)}
        </select></label>
        <label>{tr("Only this customer email")}<input name="email" type="email" /></label>
        <label>{tr("Minimum subtotal in USD")}<input name="minimum" type="number" min="0" step="0.01" /></label>
        <label>{tr("Total uses")}<input name="total_limit" type="number" min="1" max="100000" step="1" /></label>
        <label>{tr("Uses per customer")}<input name="per_customer_limit" type="number" min="1" max="100000" step="1" /></label>
        <label>{tr("Starts (your local time)")}<input name="starts" type="datetime-local" /></label>
        <label>{tr("Ends (your local time)")}<input name="ends" type="datetime-local" /></label>
      </div>
      <button className="button" disabled={busy || !data}>{tr("Create promotion")}</button>
      {error && <p role="alert">{tr(error)}</p>}
    </form>
    {data?.coupons.map(coupon => <article className="feedback-entry" key={coupon.id}>
      <h3>{coupon.code} · {coupon.kind === "percent" ? coupon.value + "%" : money(coupon.value, "USD")}</h3>
      <p className="micro">{coupon.customer_email || tr("All eligible customers")} · {
        data.items.find(item => item.id === coupon.item_id)?.title || (coupon.item_id ? tr("Specific item") : tr("All eligible items"))
      } · {coupon.ends_at ? new Date(coupon.ends_at).toLocaleString() : tr("No end date")}</p>
      <p className="micro">
        {tr("Total uses")} {coupon.total_limit ?? "∞"} · {tr("Uses per customer")} {coupon.per_customer_limit ?? "∞"} · {tr("Minimum subtotal in USD")} {money(coupon.minimum_minor, "USD")}
      </p>
      <button className="small-button" disabled={busy} onClick={() => void save({ id: coupon.id, enabled: !coupon.enabled })}>
        {tr(coupon.enabled ? "Disable code" : "Enable code")}
      </button>
    </article>)}
    <h3>{tr("Recent promotion checkouts")}</h3>
    {data?.recentAttempts.map(attempt => <p key={attempt.id}>
      {data.coupons.find(coupon => coupon.id === attempt.coupon_id)?.code} · {
        attempt.client_orders.reference
      } · {attempt.client_orders.client_name} · {tr(attempt.state)} · {
        money(attempt.discount_minor, attempt.currency)
      } {tr("off the subtotal")}
    </p>)}
  </section>;
}
