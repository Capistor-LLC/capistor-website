import {AssignedEvents} from "./EventProject";
import PartsPanel from "./PartsPanel";
import CallReservationPanel from "./CallReservationPanel";
import { consultationSlug, dubaiTimezone } from "./consultation";
import {Ownership,ProjectVersions} from "./ProjectVersions";
import {supportsVersions,versionLabels} from "./versionModel";
import { PromotionField, type AppliedPromotion } from "./Coupons";
import HourlyPanel from "./HourlyPanel";
import { OrderFeedback } from "./Feedback";
import "./customer-feedback.css";
import DownloadAll from "./DownloadAll";
import {DeliveryChecks} from "./DeliveryChecks";
import {dubaiTime, durationText} from "./printModel";
import {useLocale,useCopy,displayLocale} from "../i18n/locale";
import { ProjectAlert, ProjectMeetings, Gallery } from "./ProjectTools";
import { MediaPreview, ProjectProgress } from "./ProjectProgress";
import "./project-progress.css";
import { useCallback, useEffect, useState, ReactNode } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useAuth } from "../lib/useAuth";
import { api, exportRecord, uploadFile } from "./api";
import type { Order, OrderDetail, ProjectFile, OrderDocument } from "./types";
import { money, humanStatus } from "./types";
import { useCatalog } from "./context";
import { FIVERR_URL } from "./catalog";
import { Arrow, ButtonLink, Notice, PageIntro } from "./Shell";
import { AdminOrderTools } from "./OrderAdmin";
import { downloadAppointment } from "./calendar";
import { CheckoutCurrencySelector } from "./CheckoutCurrencySelector";
import { canCheckoutInAed, usdMinorToAedMinor, type CheckoutCurrency } from "./checkoutCurrency";
export const date = (s: string) =>
  new Date(s).toLocaleString(displayLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });
export function PrivatePage({
  children,
  admin = false,
}: {
  children: ReactNode;
  admin?: boolean;
}) {
  const tr=useCopy();
  const { user, isAdmin, loading } = useAuth();
  const location = useLocation();
  if (loading)
    return (
      <div className="page-wrap">
        <PageIntro label={tr("CLIENT WORKSPACE")} title={tr("Checking your account…")} />
      </div>
    );
  if (!user || (admin && !isAdmin))
    return (
      <Navigate
        to={`/login?next=${encodeURIComponent(location.pathname+location.search)}`}
        replace
      />
    );
  return (
    <>
      <Helmet>
        <meta name="robots" content="noindex,nofollow" />
      </Helmet>
      {children}
    </>
  );
}
export function Portal() {
  const tr=useCopy();
  const { user, signOut, isAdmin } = useAuth();
  const [assigned,count]=useState<number|null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingError, setBillingError] = useState('');
  async function openBilling() {
    setBillingBusy(true);setBillingError('');
    try {
      const result = await api<{url:string}>('billing-portal',{});
      window.location.assign(result.url);
    } catch(e) {setBillingError((e as Error).message);setBillingBusy(false);}
  }
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    api<Order[]>("orders")
      .then(rows=>setOrders([...rows].sort((a,b)=>Number(["completed","cancelled"].includes(a.status))-Number(["completed","cancelled"].includes(b.status)))))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  return (
    <div className="page-wrap">
      <Helmet>
        <title>{tr("Your projects — Capistor")}</title>
      </Helmet>
      <header className="portal-heading">
        <div>
          <p className="eyebrow">{tr("YOUR WORKSPACE")}</p>
          <h1>{tr("Your projects, in one place.")}</h1>
          <p className="micro">{user?.email}</p>
        </div>
        <div className="actions">
          <ButtonLink to="/brief">{tr("Start a project")}</ButtonLink>
          {isAdmin && (
            <ButtonLink to="/admin/commerce" secondary>
              {tr("Admin")}
            </ButtonLink>
          )}
          <button className="small-button" onClick={() => void signOut()}>
            {tr("Sign out")}
          </button>
        </div>
      </header>
      {!isAdmin&&<AssignedEvents key={user?.id} onList={count}/>}
      {error ? (
        <Notice error>
          {tr(error)}{" "}
          <button className="small-button" onClick={load}>
            {tr("Retry")}
          </button>
        </Notice>
      ) : orders === null ? (
        <p>{tr("Loading your projects…")}</p>
      ) : orders.length ? (
        <div className="orders-list">
          {orders.map((o) => (
            <Link
              to={`/portal/orders/${o.id}`}
              className="order-row"
              key={o.id}
            >
              <div>
                <p className="eyebrow">{o.reference}</p>
                <p className="micro">{date(o.created_at)}</p>
              </div>
              <div>
                <h3>{tr(o.item_snapshot.title)}</h3>
                <ProjectAlert order={o} userId={user?.id}/>
                <p className="micro">
                  {o.nextStep ? tr("Next · ")+o.nextStep.title+" · "+o.nextStep.due : o.status==="scoping" ? tr("Your proposal is being prepared") : tr(humanStatus(o.payment_status))}
                </p>
              </div>
              <span className="badge">{tr(humanStatus(o.status))}</span>
              <strong>
                {o.status==="scoping"?tr("Quote pending"):money(o.total_minor, o.currency)} <Arrow />
              </strong>
            </Link>
          ))}
        </div>
      ) : assigned?null:(
        <section className="empty-shop">
          <h2>{tr("Your next project starts here.")}</h2>
          <p>
            {tr("Describe your project or choose a service to get started.")}
          </p>
          <ButtonLink to="/services">{tr("Find a service")}</ButtonLink>
        </section>
      )}
      {orders && (orders.length>0||assigned===0||isAdmin) && <details className="panel project-billing">
        <summary>{tr("Billing and payment methods")}</summary>
        <p>{tr("Securely manage saved cards, billing details and invoices with Stripe. Saving a card is optional at checkout; each new order still requires your approval.")}</p>
        <button className="small-button" disabled={billingBusy} onClick={()=>void openBilling()}>{billingBusy ? tr('Opening Stripe…') : tr('Manage billing with Stripe')}</button>
        <p className="micro">{tr("Earlier invoices remain available in their order workspace. Billing changes do not change your Capistor sign-in details or signed agreements.")}</p>
        {billingError && <Notice error>{billingError}</Notice>}
      </details>}
    </div>
  );
}
export function OrderPage() {
  const {id}=useParams();
  return <SelectedOrder key={id}/>;
}
function SelectedOrder() {
  const ar = useLocale().lang === "ar";
  const [chosenVersion,chooseVersion]=useState("");
  const tr=useCopy();
  const { id } = useParams();
  const location = useLocation();
  const [data, setData] = useState<OrderDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setTab] = useState(() => {
    const query = new URLSearchParams(location.search);
    if (query.get("tab")==="parts")return "parts";
    if (query.get("tab")==="history")return "history";
    if (query.get("tab") === "files") return "files";
    if (query.get("tab") === "hours") return "hours";
    if (query.get("tab") === "payment") return "payment";
    if (query.get("tab") === "feedback") return "feedback";
    return query.get("tab") === "meetings" ? "meetings" : query.get("tab") === "agreements" ? "agreements" : "";
  });
  const [partsOpened,setPartsOpened]=useState(false);
  useEffect(()=>{if(selected==="parts")setPartsOpened(true);},[selected]);
  const [shortcutTarget, setShortcutTarget] = useState("");
  useEffect(()=>{
    if(location.hash==="#order-follow-up-message"&&data?.order.id){
      setTab("history");setShortcutTarget("order-follow-up-message");
    }
  },[location.key,location.hash,data?.order.id]);
  useEffect(() => {
    if (!shortcutTarget) return;
    const target = document.getElementById(shortcutTarget);
    if (target) {
      target.focus();
      target.scrollIntoView({ block: "center" });
    }
    setShortcutTarget("");
  }, [shortcutTarget, selected]);
  const [promotion, setPromotion] = useState<AppliedPromotion | null>(null);
  const [promotionNeedsCheck, setPromotionNeedsCheck] = useState(false);
  useEffect(() => { setPromotion(null); setPromotionNeedsCheck(false); }, [id]);
  const [checkoutCurrency, setCheckoutCurrency] = useState<CheckoutCurrency>("USD");
  const [bank, setBank] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (!data) return;
    const attempt = [...data.payments].reverse().find(payment => payment.provider === "stripe" && ["created", "creating", "pending"].includes(payment.state)) as (typeof data.payments[number] & { currency?: string; presentment_currency?: string | null }) | undefined;
    if(data.order.currency==="AED") setCheckoutCurrency("USD");
    else if (attempt) setCheckoutCurrency(attempt.presentment_currency === "AED" || attempt.currency === "AED" ? "AED" : "USD");
    else if (!canCheckoutInAed(data.order, promotion?.total_minor ?? data.order.total_minor)) setCheckoutCurrency("USD");
  }, [id, data, promotion]);
  const { business } = useCatalog();
  const { user } = useAuth();
  const [calendarNow,setCalendarNow] = useState(Date.now);
  const scheduledCall = data?.order.item_snapshot.slug===consultationSlug;
  const watchingReservation = (scheduledCall || !!data?.order.item_snapshot.print) && data?.order.status==="awaiting_payment";
  useEffect(()=>{
    if (!watchingReservation) return;
    const timer=window.setInterval(()=>setCalendarNow(Date.now()),3000);
    return ()=>clearInterval(timer);
  },[watchingReservation]);
  const refresh = useCallback(async () => {
    try {
      setData(await api<OrderDetail>("order", undefined, { id: id! }));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (
      !window.location.search.includes("payment=processing") ||
      data?.order.payment_status === "paid"
    )
      return;
    let count = 0;
    const interval = setInterval(() => {
      void refresh();
      if (++count >= 12) clearInterval(interval);
    }, 5000);
    return () => clearInterval(interval);
  }, [refresh, data?.order.payment_status]);
  async function action(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function pay(provider: string) {
    await action(async () => {
      const r = await api<{ url?: string; bank?: Record<string, string> }>(
        "payment",
        { order_id: id, provider, ...(provider === "stripe" && promotion ? { coupon: promotion.code } : {}), ...(provider === "stripe" && checkoutCurrency === "AED" ? { checkout_currency: "AED" } : {}) },
      );
      if (r.bank) setBank(r.bank);
      if (r.url) window.location.assign(r.url);
    });
  }
  if (!data)
    return (
      <div className="page-wrap">
        <PageIntro
          label={tr("ORDER WORKSPACE")}
          title={error ? tr("Unable to open this order") : tr("Loading your order…")}
        />
        {error && (
          <Notice error>
            {tr(error)}
            <button className="small-button" onClick={() => void refresh()}>
              {tr("Retry")}
            </button>
          </Notice>
        )}
      </div>
    );
  const { order: o, documents, signatures } = data;
  const stripeAttempt = [...data.payments].reverse().find(payment => payment.provider === "stripe" && ["created", "creating", "pending"].includes(payment.state)) as (typeof data.payments[number] & { currency?: string; presentment_currency?: string | null }) | undefined;
  const lockedCheckoutCurrency: CheckoutCurrency | undefined = stripeAttempt
    ? stripeAttempt.presentment_currency === "AED" ? "AED" : stripeAttempt.currency === "AED" ? "AED" : "USD"
    : undefined;
  const aedCheckoutTotal = promotion?.total_minor ?? o.total_minor;
  const canOfferAed = canCheckoutInAed(o, aedCheckoutTotal);
  const checkoutTotal = checkoutCurrency === "AED" && canOfferAed ? usdMinorToAedMinor(aedCheckoutTotal) : aedCheckoutTotal;
  const stripeCurrency: CheckoutCurrency = o.currency==="AED" || (checkoutCurrency === "AED" && canOfferAed) ? "AED" : "USD";
  const print=o.item_snapshot.print
  const printDeadline = print && print.until - (stripeAttempt?.state === "pending" ? 0 : 1860000);
  const printExpired = !!printDeadline && o.status === "awaiting_payment" && printDeadline <= calendarNow;
  const callCanPay = !scheduledCall || (data.callReservation &&
    ["selected","checkout"].includes(data.callReservation.state) && Date.parse(data.callReservation.expires_at)>calendarNow);
  const showReviewFollowUp = o.item_snapshot.slug === "hardware-idea-review" && o.item_snapshot.revision_limit > 0;
  const project = data.project;
  const { delivery_days: days, delivery_day_type: dayType } = o.item_snapshot;
  const deliveryWindow = `${days} ${dayType === "calendar" ? "calendar" : "business"} ${days === 1 ? "day" : "days"} after kickoff`;
  const released=o.item_snapshot.kind==="digital" && o.payment_status==="paid";
  const privateRelease=o.item_snapshot.slug?.startsWith("private-release-");
  const deliveryFiles=[...data.files.filter(f=>f.uploaded_by!==o.client_id),...data.downloads]
    .filter(f=>f.status==="approved").sort((a,b)=>a.filename.localeCompare(b.filename));
  const labels=versionLabels(deliveryFiles);
  const hasVersions=!print && (supportsVersions(o)||!!o.parent_project_id);
  const base=labels.includes(chosenVersion)?chosenVersion:labels[0]||"";
  const shownFiles=hasVersions&&base?deliveryFiles.filter(f=>f.version_label===base):deliveryFiles;
  const reportVersion=new URLSearchParams(location.search).get("version");
  const processing = location.search.includes("payment=processing") && ["unpaid","pending"].includes(o.payment_status);
  const canLeaveFeedback = o.status === "completed" && o.payment_status === "paid" && user?.id === o.client_id;
  const isHourly=o.item_snapshot.hourly_policy_version==="1";
  const defaultTab = print && !project ? "payment" : released ? "files" : processing ? "payment" : isHourly ? "hours" : project ? "progress" : "history";
  const tab = (selected==="parts"&&!data.hasParts)||(selected==="hours"&&!isHourly) ? defaultTab : selected === "feedback" && !canLeaveFeedback ? defaultTab
    : print && !project && !["payment","history","support"].includes(selected) ? "payment"
    : !project && ["progress","meetings","manage"].includes(selected) ? "history"
    : selected || defaultTab;
  const latest = documents.filter(
    (d) => !documents.some((n) => n.kind === d.kind && n.version > d.version),
  );
  const signed = (kind: string) => {
    const d = latest.find((d) => d.kind === kind && d.status === "issued");
    return (
      !!d &&
      ["client", "company"].every((p) =>
        signatures.some(
          (s) =>
            s.document_id === d.id &&
            s.party === p &&
            s.document_sha256 === d.sha256,
        ),
      )
    );
  };
  const exportsMenu = (
        <div className="actions">
          <button
            className="small-button"
            disabled={busy}
            onClick={() =>
              void action(() => exportRecord(o.id, "json", o.reference))
            }
          >
            {tr("Export full record")}
          </button>
          <button
            className="small-button"
            disabled={busy}
            onClick={() =>
              void action(() =>
                exportRecord(o.id, "csv", `${o.reference}-history`),
              )
            }
          >
            {tr("History CSV")}
          </button>
        </div>
  );
  const printReceipt = print && <section className="panel print-receipt">
        <h2>{ar ? "تفاصيل الطباعة" : "Print details"}</h2>
        {o.status === "awaiting_payment" && !processing && printDeadline && (
          printExpired ? <p>{ar ? "انتهت مهلة الدفع. احصل على سعر وموعد جديدين." : "Checkout has closed. Get an updated price and collection time."}{" "}
            </p>
          : <p>{stripeAttempt?.state === "pending" ? (ar ? "أكمل الدفع قبل" : "Finish payment by") : (ar ? "ابدأ الدفع قبل" : "Start checkout by")} <b>{dubaiTime(printDeadline, ar)}</b> · {ar ? "بتوقيت دبي" : "Dubai time"}</p>
        )}
        <details open={!project}>
          <summary>{ar ? "تفاصيل القطع والتكلفة" : "Parts and price breakdown"} · {durationText(print.quote.minutes,ar)}</summary>
          {print.quote.lines.map((part,i)=><p key={i}>{ar ? "قطعة" : "Part"} {i+1} × {part.qty} · <bdi>{part.shape.mm.map(n=>n.toFixed(2)).join(" × ")} mm</bdi> · {part.layer} mm · {part.infill}% {ar ? "حشو" : "infill"} · {part.material} · {part.colours.map(c=>tr(c)).join(" / ")}</p>)}
          <p>{ar ? "التجهيز" : "Setup"} · {money(print.quote.setup,"AED")} / {ar ? "الطباعة" : "Printing"} · {money(print.quote.printing,"AED")}</p>
          {print.quote.supplies.map(r=><p key={r.key}><bdi>{r.key==="PETG Gold" ? tr("Gold PETG") : r.key}</bdi> · ~{r.grams} g · {[r.packs ? r.packs+" × 1 kg" : "", r.stock ? r.stock+" g "+(ar ? "من المخزون" : "from stock") : ""].filter(Boolean).join(" + ")} · {money(r.cost,"AED")}</p>)}
          <p>{ar ? "الاستلام في دبي فقط. ستجد تفاصيل موقع الاستلام في محادثة الطلب." : "Dubai pickup only. Check your order messages for the collection location."}</p>
        </details>
      </section>;
  const steps = [
    "Request",
    "Agreements",
    "Payment",
    "In progress",
    "Review",
    "Complete",
  ];
  const step =
    o.status === "completed"
      ? 5
      : o.status === "client_review"
        ? 4
        : o.status === "in_progress"
          ? 3
          : o.status === "awaiting_payment"
            ? 2
            : o.status === "awaiting_agreement"
              ? 1
              : 0;
  return (
    <div className="page-wrap">
      <Helmet>
        <title>{o.reference} {tr("— Capistor workspace")}</title>
      </Helmet>
      <Link
        className="back-link"
        to={data.isAdmin ? "/admin/commerce" : "/portal"}
      >
        ← {data.isAdmin ? tr("Admin workspace") : tr("Your projects")}
      </Link>
      <header className="portal-heading">
        <div>
          <p className="eyebrow">
            {o.reference} {tr("· CREATED")} {date(o.created_at)}
          </p>
          <h1>{print ? print.printer ? tr("3D printing")+" · "+print.printer : o.item_snapshot.title : tr(o.item_snapshot.title)}</h1>
          {project && o.status !== "completed" && (o.due_at || days > 0) && (
            <p className="micro">{print ? tr("Estimated Dubai pickup")+" · "+dubaiTime(print.quote.ready, ar) : o.due_at ? tr("Project due ") + date(o.due_at) : deliveryWindow}</p>
          )}
        </div>
        {!project && exportsMenu}
      </header>
      {hasVersions&&(labels.length>0||!!o.parent_project_id||!!data.revisions?.length)&&<ProjectVersions data={data} customer={o.client_id===user?.id} labels={labels} base={base}
        select={v=>{chooseVersion(v);setTab("files");}}/>}
      {canLeaveFeedback && (
        <section className="panel order-completion" aria-labelledby="order-completion-title">
          <h2 id="order-completion-title">{tr("Thanks for your completed order")}</h2>
          <p>{tr(showReviewFollowUp
            ? "Your Hardware Idea Review is complete. You have one round of written follow-up included. Please send your remaining questions together in a single message."
            : "Your order is complete. You can return here for your files, history and conversation.")}</p>
          <div className="actions">
            {showReviewFollowUp && <button className="button" onClick={() => {
              setTab("history");
              setShortcutTarget("order-follow-up-message");
            }}>{tr("Send follow-up questions")}</button>}
            {o.payment_status === "paid" && deliveryFiles.length > 0 && (
              <button className="button secondary" onClick={() => {
                setTab("files");
                setShortcutTarget("order-file-heading");
              }}>{tr(showReviewFollowUp ? "View report" : "View files")}</button>
            )}
            {tab !== "feedback" && <button className="small-button" onClick={() => {
              setTab("feedback");
              setShortcutTarget("order-feedback");
            }}>{tr("Leave feedback")}</button>}
          </div>
        </section>
      )}
      {error && <Notice error>{tr(error)}</Notice>}
      {project && printReceipt}
      {window.location.search.includes("payment=processing") &&
        o.payment_status !== "paid" && (
          <Notice>
            {tr("Payment confirmation is still being checked. This page cannot confirm a payment on its own. Please do not pay again while it is processing.")}{" "}
            <button className="small-button" onClick={() => void refresh()}>
              {tr("Refresh status")}
            </button>
          </Notice>
        )}
      {project ? null : o.status === "cancelled" ? (
        <Notice>
          {tr("This order is cancelled. Contact Capistor if a payment still needs reconciliation.")}
        </Notice>
      ) : privateRelease || print ? null : (
        <ol className="steps">
          {steps.map((s, i) => (
            <li key={s} className={i <= step ? "done" : ""}>
              {i + 1}. {tr(s)}
            </li>
          ))}
        </ol>
      )}
      <div className={project ? "project-layout" : "portal-layout"}>
        {project && <nav className="project-nav panel" aria-label={tr("Project menu")}>
          {Object.entries({
            progress: "Progress", files: "Files", meetings: "Meetings", history: "History", scope: "Project scope",
            ...(data.hasParts?{parts:"Plan & parts"}:{}),
            ...(isHourly?{hours:"Engineering hours"}:{}),
            ...(!print ? {agreements: "NDA & contract"} : {}), payment: "Payment", support: "Support",
            ...(canLeaveFeedback ? {feedback:"Feedback"} : {}),
            ...(data.isAdmin ? {manage:"Manage order"} : {}),
          }).map(([key,label]) => <button key={key} aria-current={tab===key?"page":undefined}
            onClick={()=>setTab(key)}>{tr(label)}</button>)}
          <details><summary>{tr("Export")}</summary>{exportsMenu}</details>
        </nav>}
        <div>
          {!project && <div className="tabs" role="tablist" aria-label={tr("Order sections")}>
            {[...(isHourly?["hours"]:[]),...(print ? ["payment","history","support"] : privateRelease ? ["files","history","payment","scope","support"] : ["payment", "history", "agreements", "files", "scope", "support"]),
              ...(canLeaveFeedback ? ["feedback"] : [])].map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                aria-controls="order-tab"
                onClick={() => setTab(t)}
              >
                {tr(humanStatus(t))}
              </button>
            ))}
          </div>}
          <section id="order-tab" role={project ? "region" : "tabpanel"} aria-label={tr(humanStatus(tab))}>
            {data.hasParts&&(partsOpened||tab==="parts")&&<div hidden={tab!=="parts"}><PartsPanel key={o.id} id={o.id} refresh={refresh}/></div>}
            {isHourly&&(tab==="hours"||data.isAdmin)&&<HourlyPanel key={o.id} activeTab={tab==="hours"} onShow={()=>setTab("hours")} orderId={o.id} onChanged={refresh}/>}
            {tab === "feedback" && canLeaveFeedback && <OrderFeedback key={o.id} orderId={o.id} />}
            {project && <div hidden={tab!=="progress"}>
              <ProjectProgress userId={user?.id} visible={tab==="progress"} key={o.id} data={data} plan={project} busy={busy} run={action} open={setTab}/>
            </div>}
            {!project && tab==="payment" && printReceipt}
            {!project && tab==="payment" && processing && <div className="panel">
              <h2>{tr("Verifying your payment")}</h2>
              <p>{o.item_snapshot.kind==="digital" ? tr("Your files will appear here automatically once Stripe confirms payment.") : tr("We’re waiting for payment confirmation.")}</p>
            </div>}
            {!project && !print && tab === "payment" && !processing && <div className="panel"><h2>{o.payment_status === "paid" ? tr("Payment confirmed") : tr("Review and pay")}</h2><p>{o.payment_status === "paid" ? tr("Your payment is recorded. Your next steps and booking options are in this order workspace.") : tr("Your order details are saved. Review the total and choose an available payment method below. Your payment is confirmed only after verification by the provider.")}</p><a className="button" href="#order-payment">{o.payment_status === "paid" ? tr("View next steps") : tr("View payment options")}</a></div>}
            {tab === "history" && (
              <>
                <div className="panel">
                  <h2>{tr("Project history")}</h2>
                  <p className="micro">
                    {tr("Times are shown in your local timezone. Exports retain UTC timestamps.")}
                  </p>
                  <ol className="timeline">
                    {data.events.map((e) => (
                      <li key={e.id}>
                        <time dateTime={e.created_at}>
                          {date(e.created_at)}
                        </time>
                        <h3>{e.title}</h3>
                        {e.detail && <p>{e.detail}</p>}
                        {e.findings && (
                          <p>
                            <strong>{tr("Findings:")}</strong> {e.findings}
                          </p>
                        )}
                        {e.outcome && (
                          <p>
                            <strong>{tr("Outcome:")}</strong> {e.outcome}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
                <form
                  className="panel stack-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const message = String(new FormData(form).get("message"));
                    void action(async () => {
                      await api("message", { order_id: o.id, message });
                      form.reset();
                    });
                  }}
                >
                  <h2>{tr("Add to the conversation")}</h2>
                  <label>
                    {tr("Message")}
                    <textarea key={reportVersion} defaultValue={reportVersion&&labels.includes(reportVersion)?"["+reportVersion+"] ":""} id="order-follow-up-message" name="message" required maxLength={10000} />
                  </label>
                  <p className="micro">
                    {tr("Messages become part of this order’s permanent record.")}
                  </p>
                  <button
                    className="button"
                    disabled={busy || o.status === "cancelled"}
                  >
                    {tr("Add message")} <Arrow />
                  </button>
                </form>
              </>
            )}
            {tab === "agreements" && (
              <>
                {documents.length > 0 && <Notice>
                  {tr("Read the entire document before signing. Each signature records your name, verified email, date, consent and document fingerprint. New versions require new signatures.")}
                </Notice>}
                {documents.length === 0 ? (
                  <div className="panel">
                    <p>
                      {o.item_snapshot.kind === "digital"
                        ? tr("Your purchase is governed by the saved customer terms and product licence under Scope.")
                        : o.item_snapshot.agreement_required === false
                          ? tr("This order does not require a separate portal agreement. See Project scope for details.")
                        : tr("Your project-specific agreements are being prepared. Confidential uploads remain closed until the NDA is signed by both parties.")}
                    </p>
                  </div>
                ) : (
                  documents.map((d) => (
                    <div className="panel" key={d.id}>
                      <div className="eyebrow">
                        {d.kind} {tr("· VERSION")} {d.version} · {tr(humanStatus(d.status))}
                        {!latest.includes(d) ? tr(" · PREVIOUS VERSION") : ""}
                      </div>
                      <h2>{d.title}</h2>
                      <pre className="document-text">{d.body}</pre>
                      <p className="fingerprint">{tr("SHA-256:")} {d.sha256}</p>
                      {signatures
                        .filter((s) => s.document_id === d.id)
                        .map((s) => (
                          <div className="signature" key={s.id}>
                            <strong>{s.signer_name}</strong> · {s.party}
                            <br />
                            {s.signer_email} · {date(s.signed_at)}
                            <p className="micro">{s.consent_text}</p>
                          </div>
                        ))}
                      {d.status === "issued" &&
                        latest.includes(d) &&
                        !signatures.some(
                          (s) =>
                            s.document_id === d.id &&
                            s.party === (data.isAdmin ? "company" : "client"),
                        ) && <SignForm doc={d} busy={busy} run={action} party={data.isAdmin ? "company" : "client"} />}
                      {data.isAdmin && o.client_id === user?.id && d.status === "issued" && latest.includes(d) && !signatures.some((s) => s.document_id === d.id && s.party === "client") && <SignForm doc={d} busy={busy} run={action} party="client" />}
                    </div>
                  ))
                )}
                <div className="panel">
                  <h2>{tr("Proposal and decision history")}</h2>
                  <p className="micro">
                    {tr("Comments, objections, decisions and document versions stay dated and cannot be overwritten.")}
                  </p>
                  {data.negotiations.length ? (
                    <ol className="timeline compact">
                      {data.negotiations.map((n) => (
                        <li key={n.id}>
                          <time dateTime={n.created_at}>{date(n.created_at)}</time>
                          <h3>
                            {n.document_kind.toUpperCase()} · {tr(humanStatus(n.event_type))} · {n.actor_party}
                          </h3>
                          {n.clause_key && <p><strong>{tr("Clause:")}</strong> {n.clause_key}</p>}
                          <p>{n.message}</p>
                          {(n.previous_text || n.proposed_text) && (
                            <details>
                              <summary>{tr("Compare recorded text")}</summary>
                              <TextDifference before={n.previous_text} after={n.proposed_text} />
                            </details>
                          )}
                          {n.decision && <p><strong>{tr("Decision:")}</strong> {n.decision}</p>}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="micro">{tr("No objections or decisions recorded yet.")}</p>
                  )}
                  <NegotiationForm orderId={o.id} documents={documents} busy={busy} run={action} />
                </div>
              </>
            )}
            {tab==="meetings" && project && <ProjectMeetings data={data} run={action} busy={busy}/>}
            {tab === "files" && (
              <>
                <div className="panel">
                  <h2 id="order-file-heading" tabIndex={-1}>{tr("Project files")}</h2>
                  <p className="micro">
                    {released ? tr("Thank you for your order. Your downloads are ready.") : tr("Files are private. New uploads remain quarantined until reviewed. Approved deliverables require confirmed payment.")}
                  </p>
                  {privateRelease&&<Ownership data={data}/>}
                  {o.item_snapshot.kind === "service" &&
                    !["cancelled", "completed"].includes(o.status) && (
                    <>
                      {(o.item_snapshot.agreement_required === false || signed("nda")) ? (
                        <Upload
                          destination={{ order_id: o.id }}
                          onDone={refresh}
                        />
                      ) : (
                        <Notice>
                          {tr("Both parties must sign the current NDA before project uploads open.")}
                        </Notice>
                      )}
                    </>
                  )}
                  {o.payment_status==="paid" && o.client_id===user?.id &&
                    <DownloadAll key={base} files={shownFiles} reference={o.reference}/>}
                  <DeliveryChecks key={o.id} id={o.id}/>
                  {project && <Gallery files={data.files.filter(file => (data.isAdmin || o.payment_status === "paid" || file.uploaded_by === user?.id) && (!hasVersions||!base||file.uploaded_by===o.client_id||file.version_label===base))}/>}
                  <Files
                    projectMedia={!!project}
                    reviewHistory={data.fileReviewHistory}
                    canDownload={file => data.isAdmin || o.payment_status === "paid" || file.uploaded_by === user?.id}
                    files={[...data.files, ...data.downloads].filter(f=>!hasVersions||!base||f.uploaded_by===o.client_id||f.status!=="approved"||f.version_label===base).sort((a,b)=>a.filename.localeCompare(b.filename))}
                    admin={data.isAdmin}
                    run={action}
                  />
                </div>
              </>
            )}
            {tab === "scope" && (
              <div className="panel">
                <h2>{tr("The agreed work")}</h2>
                <p>
                  <strong>{tr("Client:")}</strong> {o.client_name}
                  {o.company && ` · ${o.company}`}
                </p>
                <p className="prose-text">
                  <strong>{tr("Brief")}</strong>
                  <br />
                  {o.brief}
                </p>
                <p className="prose-text">
                  <strong>{tr("Scope")}</strong>
                  <br />
                  {o.item_snapshot.scope}
                </p>
                <p className="prose-text">
                  <strong>{tr("Exclusions")}</strong>
                  <br />
                  {o.item_snapshot.exclusions}
                </p>
                <p>
                  <strong>{tr("Revision rounds:")}</strong>{" "}
                  {o.item_snapshot.revision_limit}
                </p>
                <p>
                  <strong>{tr("Delivery window:")}</strong>{" "}
                  {deliveryWindow}{tr(", unless your signed agreement states otherwise.")}
                </p>
                {privateRelease&&<Ownership data={data}/>}
                {!privateRelease&&o.accepted_license && (
                  <details>
                    <summary>{tr("Saved product licence")}</summary>
                    <pre className="document-text">{o.accepted_license}</pre>
                  </details>
                )}
                <details>
                  <summary>{tr("Saved customer terms & refund policy")}</summary>
                  <pre className="document-text">{o.accepted_terms}</pre>
                </details>
              </div>
            )}
            {tab === "support" && (
              <div className="panel">
                <h2>{tr("Support, refund or dispute")}</h2>
                <p>
                  {tr("Open a dated ticket here or email")} {business.contact_email} {tr("with")}
                  {` ${o.reference}`}{tr(". The request, decision and outcome remain with the order.")}
                </p>
                {data.supportCases.map((c) => (
                  <article className="support-case" key={c.id}>
                    <p className="eyebrow">{tr(humanStatus(c.case_type))} · {tr(humanStatus(c.status))} · {date(c.created_at)}</p>
                    <h3>{c.subject}</h3>
                    <p>{c.detail}</p>
                    {c.requested_remedy && <p><strong>{tr("Requested:")}</strong> {c.requested_remedy}</p>}
                    {c.decision && <p><strong>{tr("Decision:")}</strong> {c.decision}</p>}
                    {data.isAdmin && (
                      <form className="stack-form" onSubmit={(e) => {
                        e.preventDefault(); const f = new FormData(e.currentTarget);
                        void action(() => api("update-support-case", { id: c.id, status: f.get("status"), decision: f.get("decision") || "" }));
                      }}>
                        <label>{tr("Status")}<select name="status" defaultValue={c.status}><option value="open">{tr("open")}</option><option value="investigating">{tr("investigating")}</option><option value="waiting_customer">{tr("waiting_customer")}</option><option value="approved">{tr("approved")}</option><option value="resolved">{tr("resolved")}</option><option value="rejected">{tr("rejected")}</option><option value="closed">{tr("closed")}</option></select></label>
                        <label>{tr("Decision and outcome")}<textarea name="decision" defaultValue={c.decision} maxLength={20000} /></label>
                        <button className="small-button" disabled={busy}>{tr("Save ticket decision")}</button>
                      </form>
                    )}
                  </article>
                ))}
                <SupportForm orderId={o.id} busy={busy} run={action} />
              </div>
            )}
          </section>
          {data.isAdmin && (!project || tab==="manage") && (
            <AdminOrderTools data={data} run={action} busy={busy} />
          )}
          {project && tab==="payment" && <div className="panel">
            <h2>{tr("Payment confirmed")}</h2>
            <p>{o.status==="scoping"?tr("Quote pending"):money(o.total_minor, o.currency)} · {o.reference}</p>
            {data.events.filter(e=>e.kind==="payment").map(e=><p key={e.id}>{e.detail}</p>)}
            {o.invoice_pdf && <p><a className="text-link" href={o.invoice_pdf}>{tr("Download paid invoice")}</a></p>}
            {o.invoice_url && <p><a className="text-link" href={o.invoice_url}>{tr("View Stripe invoice")}</a></p>}
          </div>}
        </div>
        {!project && <aside id="order-payment">
          <div className="panel">
            <p className="eyebrow">{tr("ORDER SUMMARY")}</p>
            <div className="big-price">{o.status==="scoping"?tr("Quote pending"):money(o.total_minor, o.currency)}</div>
            <span className="badge">
              {tr("Payment:")} {tr(humanStatus(o.payment_status))}
            </span>
            <dl className="details-list">
              <dt>{tr("Status")}</dt>
              <dd>{tr(humanStatus(o.status))}</dd>
              {!privateRelease && <><dt>{tr(print ? "Estimated Dubai pickup" : "Due")}</dt>
              <dd>{print?dubaiTime(print.quote.ready, ar):o.due_at ? date(o.due_at) : tr("Confirmed at kickoff")}</dd></>}
            </dl>
            {o.outcome && <p className="prose-text">{o.outcome}</p>}
            {o.invoice_pdf && (
              <a
                className="text-link"
                target="_blank"
                rel="noreferrer"
                href={o.invoice_pdf}
              >
                {tr("Download paid invoice")} <Arrow />
              </a>
            )}
            {o.invoice_url && (
              <p>
                <a
                  className="text-link"
                  target="_blank"
                  rel="noreferrer"
                  href={o.invoice_url}
                >
                  {tr("View Stripe invoice")} <Arrow />
                </a>
              </p>
            )}
          </div>
          {o.item_snapshot.booking_required && o.payment_status === "paid" && (
            <AppointmentPanel data={data} busy={busy} run={action}
              openReport={() => { setTab("files"); setShortcutTarget("order-file-heading"); }}
              openConversation={() => { setTab("history"); setShortcutTarget("order-follow-up-message"); }}
            />
          )}
          {printExpired && !processing && <Link className="button full" to="/services/3d-printing">{tr("Refresh your print quote")}</Link>}
          {!processing && !printExpired && o.status === "awaiting_payment" &&
            ["unpaid", "pending"].includes(o.payment_status) &&
            user?.id === o.client_id && (
              <div className="panel">
                <h2>{tr("Choose how to pay")}</h2>
                <p className="micro">
                  {tr(print ? "Pay in AED by card. Your collection time is an estimate." : scheduledCall
                    ? "Stripe confirms your reservation when it verifies payment. Use the same checkout to resume if you leave before paying."
                    : "Pay by card or bank transfer. Choosing bank transfer closes any unpaid Stripe checkout first. If a card payment is already processing, wait for confirmation before sending a transfer.")}
                </p>
                {scheduledCall && <CallReservationPanel key={o.id} orderId={o.id} hold={data.callReservation}
                  now={calendarNow} busy={busy} refresh={refresh} />}
                {business.stripe_enabled && (!scheduledCall || callCanPay) && (
                  <>
                    <CheckoutCurrencySelector aedAvailable={canOfferAed} usdTotalMinor={aedCheckoutTotal} currency={stripeCurrency} setCurrency={setCheckoutCurrency} locked={!!lockedCheckoutCurrency} />
                    {!print && <PromotionField key={o.id} orderId={o.id} busy={busy} applied={promotion} onApplied={setPromotion} onDraftChange={setPromotionNeedsCheck} checkoutCurrency={stripeCurrency} />}
                    <button
                      className="button full"
                      disabled={busy || promotionNeedsCheck || !callCanPay || (checkoutCurrency === "AED" && !canOfferAed)}
                      onClick={() => void pay("stripe")}
                    >
                      {tr("Continue to Stripe")} · {money(checkoutTotal, stripeCurrency)} <Arrow />
                    </button>
                    <p className="micro">
                      {tr("Cards · Apple Pay · Google Pay · Link")}
                      <br />
                      {tr("Wallet availability depends on your device, location and account eligibility.")}
                    </p>
                  </>
                )}
                {!print && !scheduledCall && business.bank_enabled &&
                  o.item_snapshot.tax_mode !== "automatic" && (
                    <button
                      className="button secondary full"
                      disabled={busy}
                      onClick={() => void pay("bank")}
                    >
                      {tr("Bank transfer instructions")}
                    </button>
                  )}
                {!print && !scheduledCall && business.btc_enabled &&
                  o.item_snapshot.tax_mode !== "automatic" && (
                    <button
                      className="button secondary full"
                      disabled={busy}
                      onClick={() => void pay("btcpay")}
                    >
                      {tr("Pay with Bitcoin")}
                    </button>
                  )}
                {!business.stripe_enabled &&
                  (print || scheduledCall || (!business.bank_enabled && !business.btc_enabled)) && (
                    <Notice>
                      {tr("Payment options are being prepared. Please contact Capistor.")}
                    </Notice>
                  )}
                {bank && (
                  <div>
                    <Notice>
                      {tr("Send exactly")} {money(o.total_minor, o.currency)} {tr("using reference")} <strong>{o.reference}</strong>{tr(". Only cleared funds confirm payment. Contact us before sending another currency.")}
                    </Notice>
                    <dl className="details-list">
                      {Object.entries(bank).map(([k, v]) => (
                        <div key={k} style={{ gridColumn: "1/-1" }}>
                          <dt>{tr(humanStatus(k))}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </div>
            )}
          <div className="panel">
            <h3>{tr("Need a hand?")}</h3>
            <p className="micro">{tr("Include")} {o.reference} {tr("when contacting us.")}</p>
            <a
              className="text-link"
              href={`mailto:${business.contact_email}?subject=${o.reference}`}
            >
              {tr("Contact Capistor")} <Arrow />
            </a>
            {!print && !privateRelease && business.fiverr_enabled && (
              <p className="micro">
                <a href={FIVERR_URL} target="_blank" rel="noreferrer">
                  {tr("Prefer Fiverr?")}
                </a>{" "}
                {tr("Agree on that route before paying. Do not pay twice.")}
              </p>
            )}
          </div>
        </aside>}
      </div>
    </div>
  );
}
function NegotiationForm({
  orderId,
  documents,
  busy,
  run,
}: {
  orderId: string;
  documents: OrderDocument[];
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const tr=useCopy();
  return (
    <details>
      <summary>{tr("Add a comment, objection or decision")}</summary>
      <form
        className="stack-form"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          const kind = String(f.get("kind"));
          const current = [...documents].reverse().find((d) => d.kind === kind);
          void run(async () => {
            await api("negotiation", {
              order_id: orderId,
              document_id: current?.id || null,
              document_kind: kind,
              event_type: f.get("event_type"),
              clause_key: f.get("clause_key") || "",
              message: f.get("message"),
              previous_text: "",
              proposed_text: f.get("proposed_text") || "",
              decision: f.get("decision") || "",
            });
            form.reset();
          });
        }}
      >
        <div className="form-grid">
          <label className="field">
            {tr("Document")}
            <select name="kind"><option value="contract">{tr("Contract")}</option><option value="nda">{tr("NDA")}</option></select>
          </label>
          <label className="field">
            {tr("Entry type")}
            <select name="event_type"><option value="commented">{tr("Comment")}</option><option value="objected">{tr("Objection")}</option><option value="accepted">{tr("Acceptance")}</option><option value="decision">{tr("Decision")}</option></select>
          </label>
        </div>
        <label>
          {tr("Clause or subject")}
          <input name="clause_key" maxLength={120} placeholder={tr("e.g. 6. Revisions")} />
        </label>
        <label>
          {tr("Comment or reason")}
          <textarea name="message" required maxLength={10000} />
        </label>
        <label>
          {tr("Proposed replacement text (optional)")}
          <textarea name="proposed_text" maxLength={40000} />
        </label>
        <label>
          {tr("Recorded decision (optional)")}
          <textarea name="decision" maxLength={10000} />
        </label>
        <button className="button secondary" disabled={busy}>{tr("Record entry")}</button>
      </form>
    </details>
  );
}
function TextDifference({ before, after }: { before: string; after: string }) {
  const tr=useCopy();
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start++;
  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (oldEnd >= start && newEnd >= start && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd--; newEnd--;
  }
  const contextStart = Math.max(0, start - 2);
  const contextOldEnd = Math.min(oldLines.length, oldEnd + 3);
  const contextNewEnd = Math.min(newLines.length, newEnd + 3);
  return (
    <div className="document-diff">
      <div><h4>{tr("Previous")}</h4><pre className="document-text diff-old">{oldLines.slice(contextStart, contextOldEnd).join("\n") || tr("No previous text")}</pre></div>
      <div><h4>{tr("Proposed")}</h4><pre className="document-text diff-new">{newLines.slice(contextStart, contextNewEnd).join("\n") || tr("No proposed text")}</pre></div>
    </div>
  );
}

function SupportForm({
  orderId,
  busy,
  run,
}: {
  orderId: string;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const tr=useCopy();
  return (
    <details>
      <summary>{tr("Open a new ticket")}</summary>
      <form
        className="stack-form"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          void run(async () => {
            await api("support-case", {
              order_id: orderId,
              case_type: f.get("case_type"),
              subject: f.get("subject"),
              detail: f.get("detail"),
              requested_remedy: f.get("remedy") || "",
            });
            form.reset();
          });
        }}
      >
        <label>
          {tr("Ticket type")}
          <select name="case_type">
            <option value="support">{tr("General support")}</option>
            <option value="engineering_flaw">{tr("Engineering flaw guarantee")}</option>
            <option value="return">{tr("Return or physical PCB problem")}</option>
            <option value="refund">{tr("Refund request")}</option>
            <option value="dispute">{tr("Dispute")}</option>
          </select>
        </label>
        <label>{tr("Subject")}<input name="subject" required maxLength={200} /></label>
        <label>{tr("What happened?")}<textarea name="detail" required maxLength={20000} /></label>
        <label>{tr("Preferred remedy")}<textarea name="remedy" maxLength={5000} placeholder={tr("Correction, replacement or refund")} /></label>
        <button className="button" disabled={busy}>{tr("Open ticket")}</button>
      </form>
    </details>
  );
}

function AppointmentPanel({
  data,
  busy,
  run,
  openReport,
  openConversation,
}: {
  data: OrderDetail;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  openReport: () => void;
  openConversation: () => void;
}) {
  const tr=useCopy();
  const [slots, setSlots] = useState<
    { id: string; starts_at: string; ends_at: string }[]
  >([]);
  const [loaded, setLoaded] = useState(false);
  const [slotError, setSlotError] = useState("");
  const [slotAttempt, setSlotAttempt] = useState(0);
  useEffect(() => {
    if (data.appointment) return;
    let active = true;
    setLoaded(false);
    setSlotError("");
    api<{ id: string; starts_at: string; ends_at: string }[]>(
      "available-slots",
      undefined,
      { id: data.order.id },
    )
      .then((result) => { if (active) setSlots(result); })
      .catch((error) => { if (active) setSlotError((error as Error).message); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [data.appointment, data.order.id, slotAttempt]);
  const scheduledCall = data.order.item_snapshot.slug===consultationSlug;
  const timeZone = scheduledCall ? dubaiTimezone : Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (data.appointment)
    return (
      <div className="panel appointment-card">
        <p className="eyebrow">{tr("YOUR CONSULTATION")}</p>
        <h2>{scheduledCall
          ? new Intl.DateTimeFormat(displayLocale(),{dateStyle:"medium",timeStyle:"short",timeZone}).format(new Date(data.appointment.starts_at))
          : date(data.appointment.starts_at)}</h2>
        <p>{timeZone} · {tr(humanStatus(data.appointment.status))}</p>
        {data.appointment.status === "scheduled" && /^https:\/\//i.test(data.appointment.meeting_url) ? (
          <a className="button full" href={data.appointment.meeting_url} target="_blank" rel="noreferrer">{tr("Join call")} <Arrow /></a>
        ) : (
          <Notice>{data.appointment.status === "cancelled" ? tr("This appointment has been cancelled. Use the order conversation to arrange a new time.") : data.appointment.status === "scheduled" ? tr("Capistor will add the joining link to this order. Check here before your call, or use the order conversation if you need help.") : tr("This appointment is closed. Its details remain in your order history.")}</Notice>
        )}
        <button className="button secondary full" onClick={() => downloadAppointment(data.appointment!, data.order.reference)}>{tr("Download calendar event")}</button>
        {data.appointment.meeting_url.startsWith("https://meet.jit.si/") && <p className="micro">{tr("Your call opens in Jitsi. If asked to wait for a moderator, wait for your engineer to start the meeting. Keep the joining link private.")}</p>}
        {data.appointment.status === "scheduled" && data.order.status !== "completed" && !data.isAdmin &&
          data.files.some(file => file.status === "approved" && file.uploaded_by !== data.order.client_id) && (
            <div className="appointment-prep">
              <strong>{tr("Before the call")}</strong>
              <p className="micro">{tr("Read the report and post your top questions so we can use the call to work through them.")}</p>
              <div className="actions">
                <button type="button" className="small-button" onClick={openReport}>{tr("View report")}</button>
                <button type="button" className="small-button" onClick={openConversation}>{tr("Post questions")}</button>
              </div>
            </div>
          )}
        <p className="micro">{tr("Import into Apple Calendar, Google Calendar or Outlook. This is a snapshot; download it again if the appointment changes.")}</p>
      </div>
    );
  return (
    <div className="panel appointment-card">
      <p className="eyebrow">{tr("BOOK YOUR CALL")}</p>
      <h2>{tr("Choose an available time.")}</h2>
      <p>{tr("Times shown in")} {Intl.DateTimeFormat().resolvedOptions().timeZone}.</p>
      {!loaded ? <p role="status">{tr("Loading available times…")}</p> : slotError ? <><Notice error>{slotError}</Notice><button className="small-button" onClick={() => setSlotAttempt((value) => value + 1)}>{tr("Retry available times")}</button></> : slots.length ? (
        <div className="slot-list">
          {slots.map((slot) => (
            <button
              key={slot.id}
              className="small-button"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  api("book-appointment", {
                    order_id: data.order.id,
                    slot_id: slot.id,
                    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  }),
                )
              }
            >
              {date(slot.starts_at)}
            </button>
          ))}
        </div>
      ) : (
        <Notice>{tr("No appointment times are currently published. Use this order’s conversation to arrange a time with Capistor, or open a support request. Your payment and request remain recorded with this order.")}</Notice>
      )}
      {loaded && !slotError && <button className="small-button" disabled={busy} onClick={() => setSlotAttempt((value) => value + 1)}>{tr("Refresh available times")}</button>}
    </div>
  );
}

function SignForm({
  doc,
  busy,
  run,
  party,
}: {
  doc: OrderDocument;
  party: "client" | "company";
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const tr=useCopy();
  return (
    <form
      className="stack-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void run(() =>
          api("sign", {
            document_id: doc.id,
            party,
            sha256: doc.sha256,
            name: f.get("name"),
            consent: f.get("consent") === "on",
          }),
        );
      }}
    >
      <label>
        {tr("Full legal name")}
        <input name="name" required maxLength={150} autoComplete="name" />
      </label>
      <label className="checkbox">
        <input type="checkbox" name="consent" required />
        <span>
          {tr("I have read this complete document and agree to sign it electronically. I am authorised to sign for the named party. My signature applies only to this version and its SHA-256 fingerprint.")}
        </span>
      </label>
      <button className="button" disabled={busy}>
        {tr("Sign this version as")} {party === "company" ? tr("Capistor") : tr("the customer")}
      </button>
    </form>
  );
}
export function Upload({
  destination,
  onDone,
}: {
  destination: { order_id?: string; item_id?: string };
  onDone: () => void | Promise<void>;
}) {
  const tr=useCopy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  return (
    <form
      className="file-upload stack-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        const file = f.get("file") as File;
        setBusy(true);
        setError("");
        setMessage("");
        try {
          await uploadFile(file, destination, String(f.get("version")).trim() || "1");
          setMessage("Uploaded. The file is awaiting security review.");
          form.reset();
          await onDone();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        {tr("Select a file")}
        <input
          type="file"
          name="file"
          required
          accept=".pdf,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,.txt,.csv,.zip,.step,.stp,.stl,.3mf,.dxf,.dwg,.kicad_pcb,.kicad_sch,.kicad_pro,.gbr,.gerber,.drl,.sch,.brd"
        />
      </label>
      <label>
        {tr("Version / label")}{destination.order_id ? tr(" (optional)") : ""}
        <input
          name="version"
          required={!destination.order_id}
          maxLength={50}
          placeholder={tr("e.g. Prototype v1.2")}
        />
      </label>
      <p className="micro">
        {tr("Photos, MP4, MOV, WebM, engineering files, PDF, text or ZIP · up to 25 MB. Do not include passwords or unrelated personal information.")}
      </p>
      <button className="button secondary" disabled={busy}>
        {busy ? tr("Uploading & verifying…") : tr("Upload private file")}
      </button>
      {error && <Notice error>{tr(error)}</Notice>}
      {message && <Notice>{tr(message)}</Notice>}
    </form>
  );
}
export function Files({
  projectMedia = false,
  reviewHistory,
  canDownload,
  files,
  admin,
  run,
}: {
  projectMedia?: boolean;
  reviewHistory?: OrderDetail["fileReviewHistory"];
  canDownload?: (file: ProjectFile) => boolean;
  files: ProjectFile[];
  admin: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const tr=useCopy();
  const [review, setReview] = useState<string | null>(null);
  const decisionsByFile = new Map<string, NonNullable<OrderDetail["fileReviewHistory"]>>();
  for (const decision of reviewHistory ?? []) {
    const decisions = decisionsByFile.get(decision.file_id) ?? [];
    decisions.push(decision);
    decisionsByFile.set(decision.file_id, decisions);
  }
  if (!files.length) return <p className="micro">{tr("No released files yet.")}</p>;
  return (
    <>
      {files.map((f) => (
        <div key={f.id}>
          <div className="file-row">
            <div>
              <strong>{f.filename}</strong>
              <p>
                {tr("Version")} {f.version_label} ·{" "}
                {(f.size_bytes / 1024 / 1024).toFixed(2)} {tr("MB ·")}{" "}
                {date(f.created_at)}
              </p>
              <span className="badge">{tr(humanStatus(f.status))}</span>
              <p className="fingerprint">{tr("SHA-256")} {f.sha256}</p>
              {f.review_note && <p>{f.review_note}</p>}
              {!!decisionsByFile.get(f.id)?.length && (
                <details className="micro">
                  <summary>{tr("File review history")}</summary>
                  <ul>
                    {decisionsByFile.get(f.id)?.map(decision => <li key={decision.id}>
                      <time dateTime={decision.created_at}>{date(decision.created_at)}</time>
                      {" · "}{tr(humanStatus(decision.status))}
                    </li>)}
                  </ul>
                </details>
              )}
            </div>
            <div className="file-actions">
              {f.status === "approved" && canDownload && !canDownload(f) &&
                <span className="micro">{tr("Available after confirmed payment")}</span>}
              {((f.status === "approved" && (!canDownload || canDownload(f))) ||
                (admin && f.status === "quarantined")) && (
                <button
                  className="small-button"
                  onClick={() =>
                    void run(async () => {
                      const r = await api<{ url: string }>("download", {
                        file_id: f.id,
                        review: f.status === "quarantined",
                      });
                      window.location.assign(r.url);
                    })
                  }
                >
                  {f.status === "quarantined"
                    ? tr("Download for review")
                    : tr("Download")}
                </button>
              )}
              {admin && f.status !== "uploading" && (
                <button
                  className="small-button"
                  onClick={() => setReview(review === f.id ? null : f.id)}
                >
                  {f.status === "quarantined" ? tr("Review for release") : tr("Review")}
                </button>
              )}
            </div>
          </div>
          {projectMedia && (!canDownload || canDownload(f)) && <MediaPreview file={f} />}
          {review === f.id && (
            <form
              className="stack-form panel"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                void run(async () => {
                  await api("review-file", {
                    file_id: f.id,
                    status: form.get("status"),
                    review_note: form.get("note"),
                    scanned: form.get("scanned") === "on",
                  });
                  setReview(null);
                });
              }}
            >
              <p>
                {tr("This app does not include an automatic antivirus scanner. Inspect quarantined files in an isolated environment and scan them before release.")}
              </p>
              <label>
                {tr("Decision")}
                <select name="status">
                  <option value="rejected">{tr("Reject / keep access blocked")}</option>
                  <option value="approved">{tr("Approve for release")}</option>
                </select>
              </label>
              <label>
                {tr("Review findings")}
                <textarea name="note" required maxLength={2000} />
              </label>
              <label className="checkbox">
                <input type="checkbox" name="scanned" required />
                <span>
                  {tr("I have completed a malware scan and reviewed this exact file hash, including archive contents where applicable.")}
                </span>
              </label>
              <button className="button">{tr("Save review decision")}</button>
            </form>
          )}
        </div>
      ))}
    </>
  );
}
