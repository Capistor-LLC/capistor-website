import SiteAnalytics from "./SiteAnalytics";
import { StaffCoupons } from "./Coupons";
import { StaffFeedbackPanel } from "./Feedback";
import "./customer-feedback.css";
import {DeliveryChecks} from "./DeliveryChecks";
import {useCopy,displayLocale} from "../i18n/locale";
import {useAuth} from "../lib/useAuth";
import { Today } from "./Today";
import { ProjectAlert } from "./ProjectTools";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import type {
  Appointment,
  Business,
  CustomerSummary,
  Order,
  ProjectFile,
  ShopItem,
  StaffMember,
} from "./types";
import { money, humanStatus } from "./types";
import { api } from "./api";
import { Notice } from "./Shell";
import { Files, Upload, date } from "./Portal";
import { starterServices } from "./catalog";
import NotificationQueue from "./Notifications";
type Template = { id: string; title: string; body: string; approved: boolean };
type AdminData = {
  items: ShopItem[];
  orders: Order[];
  settings: Business;
  templates: Template[];
  defaults: { nda: string; contract: string };
  configured: Record<string, boolean>;
  role: StaffMember["role"];
};
type Tax = {
  active: boolean;
  settings_status: string;
  registrations: { country: string; status: string }[];
  codes: { id: string; name: string; description: string }[];
};
const newItem: ShopItem = {
  ...starterServices[0],
  id: "",
  slug: "",
  title: "",
  summary: "",
  description: "",
  kind: "digital",
  category: "PCB design",
  image_url: "",
  scope: "",
  exclusions: "",
  price_minor: 1000,
  delivery_days: 0,
  published: false,
  checkout_enabled: false,
  agreement_required: false,
  booking_required: false,
};
export default function CommerceAdmin() {
  const tr=useCopy();
  const {user}=useAuth();
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("today");
  const [search,setSearch]=useState("");
  const [orderFilter,setOrderFilter]=useState("all");
  const [page,setPage]=useState(0);
  const [selected, setSelected] = useState<ShopItem | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [tax, setTax] = useState<Tax | null>(null);
  const load = useCallback(async () => {
    const loaded = await api<AdminData>("admin");
    setData(loaded);
    if (loaded.role === "editor") setTab("products");

  }, []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);
  const loadFiles = useCallback(async () => {
    setFiles(
      selected?.id
        ? await api<ProjectFile[]>("item-files", undefined, { id: selected.id })
        : [],
    );
  }, [selected?.id]);
  useEffect(() => {
    loadFiles().catch((e) => setError(e.message));
  }, [loadFiles]);
  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      await load();
      await loadFiles();
      setNotice("Saved successfully.");
      window.dispatchEvent(new Event("catalog:refresh"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <div className="page-wrap">
        <div className="page-intro">
          <h1>{tr("Business workspace")}</h1>
        </div>
        {error ? (
          <Notice error>
            {tr(error)}
            <button
              onClick={() => load().catch((e) => setError(e.message))}
              className="small-button"
            >
              {tr("Retry")}
            </button>
          </Notice>
        ) : (
          <p>{tr("Loading…")}</p>
        )}
      </div>
    );
  const filtered = data.orders.filter(o=>{
    if(orderFilter==="active" && ["completed","cancelled"].includes(o.status))return false;
    if(orderFilter==="quotes" && !["received","scoping"].includes(o.status))return false;
    if(orderFilter==="paid" && o.payment_status!=="paid")return false;
    if(orderFilter==="pending" && o.payment_status!=="pending")return false;
    if(orderFilter==="closed" && !["completed","cancelled"].includes(o.status))return false;
    return [o.client_name,o.reference,o.company,o.item_snapshot.title,o.status].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  });
  const lastPage=Math.max(0,Math.ceil(filtered.length/20)-1);
  const currentPage=Math.min(page,lastPage);
  const allowedTabs =
    data.role === "editor"
      ? ["products"]
      : data.role === "engineer"
        ? ["orders", "products", "calendar"]
        : data.role === "support"
          ? ["orders", "customers", "calendar", "notifications"]
          : data.role === "sales"
            ? ["orders", "customers", "calendar", "legal templates"]
            : [
                "orders",
                "products",
                "customers",
                "calendar",
                "staff access",
                "notifications",
                "promotion codes",
                "customer feedback",
                "site analytics",
                "company & payments",
                "legal templates",
              ];
  return (
    <div className="page-wrap">
      <Helmet>
        <title>{tr("Business workspace — Capistor")}</title>
      </Helmet>
      <header className="portal-heading">
        <div>
          <p className="eyebrow">{tr("CAPISTOR ADMIN · TWO-FACTOR PROTECTED")}</p>
          <h1>{tr("Your business workspace.")}</h1>
        </div>
        <div className="actions">
          <button
            className="small-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const result = await api<{ configured: boolean }>(
                  "rebuild",
                  {},
                );
                setNotice(
                  result.configured
                    ? "Public page updates are building. They will appear after deployment finishes."
                    : "Your changes are saved. Set the deploy hook in hosting settings, or redeploy manually, to refresh the pages search engines see.",
                );
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {tr("Publish page updates")}
          </button>
          {["owner", "admin"].includes(data.role) && (
            <Link className="small-button" to="/admin/blog">
              {tr("Manage blog posts ↗")}
            </Link>
          )}
        </div>
      </header>
      <div className="tabs" role="tablist" aria-label={tr("Business sections")}>
        {(data.role==="editor" ? allowedTabs : ["today",...allowedTabs]).map(
          (t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
            >
              {tr(t)}
            </button>
          ),
        )}
      </div>
      {error && <Notice error>{tr(error)}</Notice>}
      {notice && <Notice>{tr(notice)}</Notice>}
      {tab==="today" && data.role!=="editor" && <Today orders={data.orders} user={user?.id} mail={allowedTabs.includes("notifications")} reload={load} show={setTab} />}
      {tab === "notifications" && <NotificationQueue />}
      {tab === "promotion codes" && <StaffCoupons />}
      {tab === "customer feedback" && <StaffFeedbackPanel />}
      {tab === "site analytics" && <SiteAnalytics />}
      {tab === "orders" && (
        <>
          <p className="micro">
            {tr("Latest 200 orders. Open an order to issue agreements, publish updates, review files, and reconcile bank payments.")}
          </p>
          <input className="order-search" type="search" aria-label={tr("Search orders")} placeholder={tr("Search name, company, project or order ID")} value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} />
          <select className="order-search" aria-label={tr("Filter orders")} value={orderFilter} onChange={e=>{setOrderFilter(e.target.value);setPage(0)}}>
            <option value="all">{tr("All orders")}</option><option value="active">{tr("Active")}</option><option value="quotes">{tr("Awaiting proposal")}</option>
            <option value="pending">{tr("Pending payment")}</option><option value="paid">{tr("Paid")}</option><option value="closed">{tr("Closed")}</option>
          </select>
          {lastPage>0 && <div className="actions">
            <button className="small-button" disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>{tr("Previous")}</button>
            <span>{tr("Page")} {currentPage+1} {tr("of")} {lastPage+1}</span>
            <button className="small-button" disabled={currentPage===lastPage} onClick={()=>setPage(currentPage+1)}>{tr("Next")}</button>
          </div>}
          {data.orders.length>0 && !filtered.length && <p role="status">{tr("No matching orders. Try a different search or filter.")}</p>}
          <div className="orders-list">
            {data.orders.length ? (
              filtered.slice(currentPage*20,currentPage*20+20).map((o) => (
                <Link
                  className="order-row"
                  to={`/portal/orders/${o.id}`}
                  key={o.id}
                >
                  <div>
                    <p className="eyebrow">{o.reference}</p>
                    <p className="micro">{date(o.created_at)}</p>
                  </div>
                  <div>
                    <h3>{tr(o.item_snapshot.title)}</h3>
                    <ProjectAlert order={o} userId={user?.id}/>
                    {o.needsPlan && <strong className="plan-prompt">{tr("Set up checkpoints →")}</strong>}
                    <p>
                      {o.client_name} · {o.company}
                    </p>
                  </div>
                  <span className="badge">{tr(humanStatus(o.status))}</span>
                  <div>
                    {o.status==="scoping"?tr("Quote pending"):money(o.total_minor, o.currency)}
                    <p className="micro">{tr(humanStatus(o.payment_status))}</p>
                  </div>
                </Link>
              ))
            ) : (
              <div className="panel">
                <h2>{tr("No orders yet.")}</h2>
                <p>
                  {tr("Publish your offers, complete your policies and enable the payment routes you’re ready to support.")}
                </p>
              </div>
            )}
          </div>
        </>
      )}
      {tab === "products" && (
        <div className="admin-grid">
          <aside className="admin-list">
            <button onClick={() => setSelected({ ...newItem })}>
              {tr("+ New product or service")}
            </button>
            {data.items.map((i) => (
              <button onClick={() => setSelected(i)} key={i.id}>
                <strong>{i.title}</strong>
                <br />
                {money(i.price_minor, i.currency)} ·{" "}
                {i.slug.startsWith("private-release-") ? tr("Private delivery") : i.published ? tr("Published") : tr("Draft")}
              </button>
            ))}
          </aside>
          <div>
            {selected?.slug.startsWith("private-release-") ? (
              <div className="panel">
                <h2>{selected.title}</h2>
                <p>{tr("Private delivery")} · {money(selected.price_minor,selected.currency)}</p>
                {["owner","admin","engineer"].includes(data.role)&&<DeliveryChecks key={selected.id} id={selected.id} source="release"/>}
                <Files files={files} admin run={run}/>
              </div>
            ) : selected ? (
              <>
                <ItemEditor
                  key={`${selected.id}-${selected.slug}`}
                  item={selected}
                  busy={busy}
                  codes={tax?.codes || []}
                  save={(item) =>
                    run(async () => {
                      const saved = await api<ShopItem>("save-item", item);
                      setSelected(saved);
                    })
                  }
                />
                {selected.id && (
                  <div className="panel">
                    <h2>{tr("Downloadable product files")}</h2>
                    <p className="micro">
                      {tr("Use only for digital products. Save first, upload files, scan and approve them, then enable checkout. Purchases retain access to the approved files included at the time of ordering.")}
                    </p>
                    <Upload
                      destination={{ item_id: selected.id }}
                      onDone={loadFiles}
                    />
                    <Files files={files} admin run={run} />
                  </div>
                )}
              </>
            ) : (
              <div className="panel">
                <h2>{tr("Your catalogue, your prices.")}</h2>
                <p>
                  {tr("Select an item or create a new product. Prices are entered in normal currency units. Existing orders preserve the price and licence they were placed with.")}
                </p>
              </div>
            )}
            <button
              className="small-button"
              disabled={busy}
              onClick={() =>
                void run(async () => setTax(await api<Tax>("tax")))
              }
            >
              {tr("Load Stripe Tax status & classifications")}
            </button>
            {tax && (
              <Notice>
                {tax.active
                  ? tr("Tax settings and a registration are active. Confirm the correct classification with your accountant.")
                  : tr("Automatic Tax is not ready. Complete the required registration in Stripe before selecting automatic tax.")}
              </Notice>
            )}
          </div>
        </div>
      )}
      {tab === "customers" && <CustomersPanel />}
      {tab === "calendar" && <CalendarPanel />}
      {tab === "staff access" && <StaffPanel />}
      {tab === "company & payments" && (
        <>
          <div className="panel">
            <h2>{tr("Connection status")}</h2>
            <div className="form-grid">
              {Object.entries(data.configured).map(([k, v]) => (
                <p key={k}>
                  <span className="badge">
                    {k}: {v ? tr("Configured") : tr("Setup needed")}
                  </span>
                </p>
              ))}
            </div>
            <p className="micro">
              {tr("A configured secret is not proof that a provider is live or fully tested. Stripe business verification, webhook delivery, tax registrations and wallet eligibility must be checked separately.")}
            </p>
            <button
              className="small-button"
              onClick={() =>
                void run(async () => setTax(await api<Tax>("tax")))
              }
            >
              {tr("Check Stripe Tax")}
            </button>
            {tax && (
              <Notice>
                {tr("Settings:")} {tax.settings_status}{tr(". Active registrations:")}{" "}
                {tax.registrations.map((r) => r.country).join(", ") || tr("None")}.{" "}
                {tax.active
                  ? tr("Ready for classification review.")
                  : tr("Automatic tax remains gated.")}
              </Notice>
            )}
          </div>
          <Settings
            settings={data.settings}
            busy={busy}
            save={(s) => run(() => api("save-settings", s))}
          />
        </>
      )}
      {tab === "legal templates" && (
        <div className="panel admin-form">
          <h2>{tr("Agreement templates")}</h2>
          <Notice>
            {tr("These are starting drafts, not a guarantee of legal enforceability. Have the terms reviewed for your business and applicable law. Approving a template allows service order requests; each generated client document still requires your review, issue and signature.")}
          </Notice>
          <p className="micro">
            {tr("Available fields: company_name, company_address, client_name, client_company, client_address, client_email, effective_date, support_email, reference, project_title, scope, exclusions, total, delivery_days, revisions and brief. Wrap a field in double braces, for example")} {tr("{{client_name}}")}.
          </p>
          {(["nda", "contract"] as const).map((kind) => {
            const t = data.templates.find((t) => t.id === kind);
            return (
              <form
                className="stack-form"
                key={`${kind}-${t?.body}`}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void run(() =>
                    api("save-template", {
                      id: kind,
                      title: f.get("title"),
                      body: f.get("body"),
                      approved: f.get("approved") === "on",
                    }),
                  );
                }}
              >
                <h3>{kind.toUpperCase()}</h3>
                <label>
                  {tr("Title")}
                  <input
                    name="title"
                    defaultValue={
                      t?.title ||
                      (kind === "nda"
                        ? "Mutual confidentiality agreement"
                        : "Engineering services agreement")
                    }
                    required
                  />
                </label>
                <label>
                  {tr("Template text")}
                  <textarea
                    className="large"
                    name="body"
                    defaultValue={t?.body || data.defaults[kind]}
                    required
                    maxLength={40000}
                  />
                </label>
                <label className="checkbox">
                  <input
                    name="approved"
                    type="checkbox"
                    defaultChecked={t?.approved}
                  />
                  <span>
                    {tr("The template has been reviewed and all required clauses are complete.")}
                  </span>
                </label>
                <button className="button" disabled={busy}>
                  {tr("Save template")}
                </button>
              </form>
            );
          })}
        </div>
      )}
    </div>
  );
}
function ItemEditor({
  item,
  busy,
  codes,
  save,
}: {
  item: ShopItem;
  busy: boolean;
  codes: Tax["codes"];
  save: (item: unknown) => Promise<void>;
}) {
  const tr=useCopy();
  return (
    <form
      className="panel admin-form stack-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const s = (key: string) => String(f.get(key) || "");
        void save({
          ...(item.id ? { id: item.id } : {}),
          slug: s("slug"),
          title: s("title"),
          kind: s("kind"),
          category: s("category"),
          summary: s("summary"),
          description: s("description"),
          image_url: s("image_url"),
          price_minor: Math.round(Number(f.get("price")) * 100),
          currency: s("currency"),
          tax_mode: s("tax_mode"),
          tax_code: s("tax_code"),
          tax_bps: Math.round(Number(f.get("tax")) * 100),
          delivery_days: Number(f.get("delivery_days")),
          revision_limit: Number(f.get("revision_limit")),
          scope: s("scope"),
          exclusions: s("exclusions"),
          license_text: s("license_text"),
          version: s("version"),
          published: f.get("published") === "on",
          checkout_enabled: f.get("checkout_enabled") === "on",
          requires_quote: f.get("requires_quote") === "on",
          agreement_required: f.get("agreement_required") === "on",
          booking_required: f.get("booking_required") === "on",
        });
      }}
    >
      <h2>{item.id ? tr("Edit offer") : tr("Create an offer")}</h2>
      <div className="form-grid">
        <label className="field">
          {tr("Title")}
          <input
            name="title"
            defaultValue={item.title}
            required
            maxLength={150}
          />
        </label>
        <label className="field">
          {tr("URL slug")}
          <input
            name="slug"
            defaultValue={item.slug}
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={120}
          />
        </label>
        <label className="field">
          {tr("Offer type")}
          <select name="kind" defaultValue={item.kind}>
            <option value="digital">{tr("Downloadable product")}</option>
            <option value="service">{tr("Service")}</option>
          </select>
        </label>
        <label className="field">
          {tr("Category")}
          <input
            name="category"
            defaultValue={item.category}
            required
            maxLength={80}
          />
        </label>
        <label className="field">
          {tr("Price")}
          <input
            name="price"
            type="number"
            min="1"
            max="1000000"
            step="0.01"
            required
            defaultValue={item.price_minor / 100}
          />
        </label>
        <label className="field">
          {tr("Currency")}
          <select name="currency" defaultValue={item.currency}>
            {["USD", "AED", "EUR", "GBP"].map((c) => (
              <option key={c} value={c}>{tr(c)}</option>
            ))}
          </select>
        </label>
        <label className="field">
          {tr("Tax treatment")}
          <select name="tax_mode" defaultValue={item.tax_mode}>
            <option value="none">{tr("No tax collection configured")}</option>
            <option value="manual">{tr("Manual rate (added to price)")}</option>
            <option value="automatic">{tr("Stripe Tax (included in price)")}</option>
          </select>
        </label>
        <label className="field">
          {tr("Manual tax percentage")}
          <input
            name="tax"
            type="number"
            min="0"
            max="25"
            step="0.01"
            defaultValue={item.tax_bps / 100}
          />
        </label>
        <label className="field wide">
          {tr("Stripe tax code (automatic mode only)")}
          <input
            name="tax_code"
            list="tax-codes"
            defaultValue={item.tax_code}
            maxLength={100}
          />
          <datalist id="tax-codes">
            {codes.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name}
              </option>
            ))}
          </datalist>
          <span className="micro">
            {tr("Set manual rate to 0 for other modes. Automatic Tax requires an active registration and uses Stripe only.")}
          </span>
        </label>
        <label className="field">
          {tr("Business days after kickoff")}
          <input
            name="delivery_days"
            type="number"
            min="0"
            max="365"
            defaultValue={item.delivery_days}
            required
          />
        </label>
        <label className="field">
          {tr("Revision rounds")}
          <input
            name="revision_limit"
            type="number"
            min="0"
            max="20"
            defaultValue={item.revision_limit}
            required
          />
        </label>
        <label className="field">
          {tr("Version")}
          <input
            name="version"
            defaultValue={item.version}
            required
            maxLength={50}
          />
        </label>
        <label className="field">
          {tr("Cover image URL")}
          <input
            name="image_url"
            defaultValue={item.image_url}
            placeholder={tr("https://… or /public-image.webp")}
          />
        </label>
      </div>
      {[
        ["summary", "Short description", item.summary],
        [
          "description",
          "Description, requirements & compatibility",
          item.description,
        ],
        ["scope", "Exact inclusions / file list", item.scope],
        ["exclusions", "Exclusions / limitations", item.exclusions],
        [
          "license_text",
          "Licence: allowed use, redistribution, resale, attribution & restrictions",
          item.license_text,
        ],
      ].map(([name, label, value]) => (
        <label key={name}>
          {tr(label)}
          <textarea
            name={name}
            defaultValue={value}
            required={["summary", "scope", "exclusions"].includes(name)}
            maxLength={name === "summary" ? 300 : 20000}
          />
        </label>
      ))}
      {[
        ["published", "Publish on the website", item.published],
        [
          "checkout_enabled",
          "Enable online ordering (digital products require approved files)",
          item.checkout_enabled,
        ],
        [
          "requires_quote",
          "Custom service: final scope and price require a quote",
          item.requires_quote,
        ],
        [
          "agreement_required",
          "Require a project NDA and services agreement before payment",
          item.agreement_required,
        ],
        [
          "booking_required",
          "This service is a scheduled consultation",
          item.booking_required,
        ],
      ].map(([name, label, checked]) => (
        <label className="checkbox" key={String(name)}>
          <input
            name={String(name)}
            type="checkbox"
            defaultChecked={Boolean(checked)}
          />
          <span>{tr(String(label))}</span>
        </label>
      ))}
      <button className="button" disabled={busy}>
        {tr("Save offer")}
      </button>
    </form>
  );
}
function Settings({
  settings: s,
  busy,
  save,
}: {
  settings: Business;
  busy: boolean;
  save: (s: unknown) => Promise<void>;
}) {
  const tr=useCopy();
  return (
    <form
      className="panel admin-form stack-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const values: Record<string, string | boolean> = {};
        for (const key of [
          "legal_name",
          "contact_email",
          "address",
          "registration_number",
          "verification_url",
          "portrait_url",
          "license_url",
          "terms",
          "privacy",
          "refund_policy",
        ])
          values[key] = String(f.get(key) || "");
        for (const key of [
          "license_redacted_confirmed",
          "legal_approved",
          "bank_enabled",
          "stripe_enabled",
          "btc_enabled",
          "fiverr_enabled",
        ])
          values[key] = f.get(key) === "on";
        void save(values);
      }}
    >
      <h2>{tr("Company, trust & payment options")}</h2>
      <div className="form-grid">
        {[
          ["legal_name", "Legal company name"],
          ["contact_email", "Contact email"],
          ["address", "Business address"],
          ["registration_number", "Business registration number"],
          ["verification_url", "Official registry verification URL"],
          ["portrait_url", "Portrait image URL"],
          ["license_url", "Public, redacted licence URL"],
        ].map(([key, label]) => (
          <label className="field" key={key}>
            {tr(label)}
            <input
              name={key}
              type={key === "contact_email" ? "email" : "text"}
              defaultValue={String(s[key as keyof Business] || "")}
              required={["legal_name", "contact_email", "address"].includes(
                key,
              )}
            />
          </label>
        ))}
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          name="license_redacted_confirmed"
          defaultChecked={s.license_redacted_confirmed}
        />
        <span>
          {tr("The public licence copy excludes sensitive IDs, signatures and personal information.")}
        </span>
      </label>
      {[
        ["terms", "Customer terms"],
        ["privacy", "Privacy & data retention policy"],
        ["refund_policy", "Cancellation & refund policy"],
      ].map(([key, label]) => (
        <label key={key}>
          {tr(label)}
          <textarea
            name={key}
            className="large"
            defaultValue={String(s[key as keyof Business] || "")}
            maxLength={key === "refund_policy" ? 20000 : 40000}
          />
        </label>
      ))}
      <label className="checkbox">
        <input
          name="legal_approved"
          type="checkbox"
          defaultChecked={s.legal_approved}
        />
        <span>
          {tr("I have reviewed and approved the published customer policies. This permits ordering where individual offers are enabled.")}
        </span>
      </label>
      <h3>{tr("Payment routes")}</h3>
      {[
        [
          "stripe_enabled",
          "Enable Stripe Checkout (cards and eligible Apple Pay, Google Pay & Link)",
        ],
        ["bank_enabled", "Enable private bank transfer instructions"],
        ["btc_enabled", "Enable the configured BTCPay server"],
        ["fiverr_enabled", "Show the external Fiverr ordering option"],
      ].map(([key, label]) => (
        <label className="checkbox" key={key}>
          <input
            name={key}
            type="checkbox"
            defaultChecked={Boolean(s[key as keyof Business])}
          />
          <span>{tr(String(label))}</span>
        </label>
      ))}
      <p className="micro">
        {tr("Secrets and bank details are configured on the server, never in public frontend settings. Enabling a route requires its server configuration.")}
      </p>
      <button className="button" disabled={busy}>
        {tr("Save business settings")}
      </button>
    </form>
  );
}

function StaffPanel() {
  const tr=useCopy();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<StaffMember[]>("staff").then(setStaff).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="panel admin-form">
      <h2>{tr("Staff access and permissions")}</h2>
      <p>
        {tr("Every staff account needs its own verified login and authenticator. Roles control business access; only the owner can invite, change or disable staff.")}
      </p>
      {error && <Notice error>{tr(error)}</Notice>}
      {notice && <Notice>{tr(notice)}</Notice>}
      <div className="staff-list">
        {staff.map((s) => (
          <div className="staff-row" key={s.user_id}>
            <div><strong>{s.display_name}</strong><p className="micro">{s.email}</p></div>
            <span className="badge">{s.role}</span>
            <span>{s.active ? tr("Active") : tr("Disabled")}</span>
          </div>
        ))}
      </div>
      <details>
        <summary>{tr("Invite or update a staff member")}</summary>
        <form
          className="stack-form"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = new FormData(form);
            setBusy(true); setError(""); setNotice("");
            api<{ invited: boolean }>("save-staff", {
              email: f.get("email"),
              display_name: f.get("display_name"),
              role: f.get("role"),
              active: f.get("active") === "on",
            })
              .then((r) => {
                setNotice(r.invited ? "Invitation sent and access prepared." : "Staff access updated.");
                form.reset();
                load();
              })
              .catch((e) => setError(e.message))
              .finally(() => setBusy(false));
          }}
        >
          <div className="form-grid">
            <label className="field">{tr("Full name")}<input name="display_name" required maxLength={150} /></label>
            <label className="field">{tr("Email")}<input name="email" type="email" required /></label>
            <label className="field">{tr("Role")}<select name="role"><option value="admin">{tr("Administrator")}</option><option value="sales">{tr("Sales")}</option><option value="engineer">{tr("Engineer")}</option><option value="support">{tr("Support")}</option><option value="editor">{tr("Content editor")}</option><option value="owner">{tr("Owner")}</option></select></label>
          </div>
          <label className="checkbox"><input type="checkbox" name="active" defaultChecked /><span>{tr("Access is active")}</span></label>
          <button className="button" disabled={busy}>{tr("Save staff access")}</button>
        </form>
      </details>
    </div>
  );
}

function CustomersPanel() {
  const tr=useCopy();
  const [customers, setCustomers] = useState<CustomerSummary[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<CustomerSummary[]>("customers").then(setCustomers).catch((e) => setError(e.message));
  }, []);
  return (
    <div className="panel admin-form">
      <h2>{tr("Customer profiles and buying journey")}</h2>
      <p className="micro">
        {tr("This panel shows historical account activity and operational orders. Current consented browsing totals are in Site analytics.")}
      </p>
      {error && <Notice error>{tr(error)}</Notice>}
      {!customers ? <p>{tr("Loading customer profiles…")}</p> : customers.length ? (
        <div className="customer-table-wrap">
          <table className="customer-table">
            <thead><tr><th>{tr("Customer")}</th><th>{tr("Phone")}</th><th>{tr("Journey")}</th><th>{tr("Orders")}</th><th>{tr("Relationship")}</th></tr></thead>
            <tbody>{customers.map((c) => (
              <tr key={c.user_id}>
                <td><strong>{c.full_name || c.email}</strong><br /><span className="micro">{c.company}<br />{c.email}</span></td>
                <td>{c.phone_e164 || tr("Not provided")}<br /><span className="micro">{c.phone_verified_at ? tr("Verified") : tr("Not SMS-verified")}{c.marketing_phone_consent_at ? tr(" · marketing opted in") : ""}</span></td>
                <td>{c.visits} {tr("visits")}<br />{c.product_views} {tr("product views")}<br />{c.checkout_starts} {tr("checkout starts")}{(c.google_ads>0 || c.google_referrals>0) && <><br />{tr("Google Ads ·")} {c.google_ads} {tr("requests,")} {c.google_paid} {tr("paid")}<br />{tr("Other Google referrals ·")} {c.google_referrals} {tr("requests")}</>}{c.recent_products.length ? <><br /><span className="micro">{tr("Recent:")} {c.recent_products.join(", ")}</span></> : null}</td>
                <td>{c.orders} {tr("total")}<br />{c.paid_orders} {tr("paid")}<br />{c.refunds} {tr("refunds ·")} {c.disputes} {tr("disputes")}</td>
                <td>{tr("Since")} {date(c.created_at)}<br /><span className="micro">{tr("Last seen")} {c.last_seen_at ? date(c.last_seen_at) : tr("not recorded")}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p>{tr("No customer profiles yet.")}</p>}
    </div>
  );
}

function CalendarPanel() {
  const tr=useCopy();
  const [calendar, setCalendar] = useState<{ slots: { id: string; starts_at: string; ends_at: string; status: string }[]; appointments: (Appointment & { client_orders?: { reference: string } })[]; meetings: (Appointment & { client_orders?: { reference: string } })[] } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<{ slots: { id: string; starts_at: string; ends_at: string; status: string }[]; appointments: (Appointment & { client_orders?: { reference: string } })[]; meetings: (Appointment & { client_orders?: { reference: string } })[] }>("calendar").then(setCalendar).catch((e) => setError(e.message)), []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="admin-grid calendar-admin">
      <div className="panel admin-form">
        {calendar?.meetings.length ? <>
          <h2>{tr("Project meetings")}</h2>
          {calendar.meetings.map(m=><article key={m.id} className="appointment-row">
            <strong>{date(m.starts_at)} · {(Date.parse(m.ends_at)-Date.parse(m.starts_at))/60000} {tr("minutes")}</strong>
            <div className="actions">
              <Link className="text-link" to={`/portal/orders/${m.order_id}?tab=meetings`}>{m.client_orders?.reference} {tr("· Manage meeting")}</Link>
              <a className="small-button" href={m.meeting_url} target="_blank" rel="noreferrer">{tr("Join")}</a>
            </div>
          </article>)}
        </> : null}
        <h2>{tr("Upcoming consultations")}</h2>
        <p>{tr("Paid bookings receive a joining link automatically. For Jitsi calls, open the link a few minutes early and sign in as host. Only admit the expected client.")}</p>
        {error && <Notice error>{tr(error)}</Notice>}
        {notice && <Notice>{tr(notice)}</Notice>}
        {calendar?.appointments.length ? calendar.appointments.map((a) => (
          <article className="appointment-row" key={a.id + a.starts_at + a.status}>
            <p className="eyebrow">{date(a.starts_at)} · {tr(humanStatus(a.status))}</p>
            <p>{tr("Order")} <Link to={`/portal/orders/${a.order_id}`}>{a.client_orders?.reference ?? a.order_id}</Link></p>
            <form className="stack-form" onSubmit={(e) => {
              e.preventDefault(); const f = new FormData(e.currentTarget);
              const slot = f.get("slot_id");
              if (!slot && f.get("status") === "cancelled" && a.status !== "cancelled" &&
                !window.confirm(tr("Cancel this consultation? You can choose a new slot for the same order later."))) return;
              setBusy(true); setError(""); setNotice("");
              api("update-appointment", { id: a.id, slot_id: slot || null, meeting_url: f.get("meeting_url") || "", status: slot ? "scheduled" : f.get("status"), notes: f.get("notes") || "" })
                .then(() => { setNotice(slot ? "Consultation rescheduled. Client email queued." : "Appointment updated."); load(); })
                .catch((e) => setError(e.message)).finally(() => setBusy(false));
            }}>
              {a.meeting_url && <a className="small-button" href={a.meeting_url} target="_blank" rel="noreferrer">{tr("Open meeting")}</a>}
              <label>{tr("Meeting URL")}<input name="meeting_url" type="url" defaultValue={a.meeting_url} placeholder={tr("https://…")} /></label>
              <label>{tr("Status")}<select name="status" defaultValue={a.status}><option value="scheduled">{tr("scheduled")}</option><option value="completed">{tr("completed")}</option><option value="cancelled">{tr("cancelled")}</option><option value="no_show">{tr("no_show")}</option></select></label>
              {["scheduled", "cancelled"].includes(a.status) && (
                <label>{tr("Move to a new time (UAE)")}
                  <select name="slot_id" defaultValue="">
                    <option value="">{tr("Keep current time")}</option>
                    {calendar.slots.filter((slot) => slot.status === "open" && Date.parse(slot.starts_at) > Date.now()).map((slot) => (
                      <option key={slot.id} value={slot.id}>
                        {new Intl.DateTimeFormat(displayLocale()??"en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dubai" }).format(new Date(slot.starts_at))}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>{tr("Notes visible to the client")}<textarea name="notes" defaultValue={a.notes} /></label>
              <button className="small-button" disabled={busy}>{tr("Update appointment")}</button>
            </form>
          </article>
        )) : <p>{tr("No consultations booked.")}</p>}
      </div>
      <div className="panel admin-form">
        <h2>{tr("Publish available times")}</h2>
        <p>{tr("Daily consultations run 10 am–9 pm UAE time, with 45-minute calls and 15-minute gaps. The next 30 days are replenished automatically. Block any time you cannot attend; blocked slots stay blocked. Dates below use your device timezone.")}</p>
        <form className="stack-form" onSubmit={(e) => {
          e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); setBusy(true); setError("");
          api("add-availability", { starts_at: new Date(String(f.get("starts_at"))).toISOString(), ends_at: new Date(String(f.get("ends_at"))).toISOString() })
            .then(() => { setNotice("Availability published."); form.reset(); load(); })
            .catch((e) => setError(e.message)).finally(() => setBusy(false));
        }}>
          <label>{tr("Start")}<input name="starts_at" type="datetime-local" required /></label>
          <label>{tr("End")}<input name="ends_at" type="datetime-local" required /></label>
          <button className="button" disabled={busy}>{tr("Add available time")}</button>
        </form>
        <h3>{tr("Open and booked slots")}</h3>
        {calendar?.slots.map((s) => <div className="appointment-row" key={s.id}><p><span className="badge">{s.status}</span> {date(s.starts_at)} – {date(s.ends_at)}</p>
          {["open","blocked"].includes(s.status) && <button className="small-button" disabled={busy} onClick={() => {
            setBusy(true); setError("");
            api("set-availability",{id:s.id,status:s.status === "open" ? "blocked" : "open"})
              .then(() => {setNotice("Availability updated."); return load();})
              .catch(e=>setError(e.message)).finally(()=>setBusy(false));
          }}>{s.status === "open" ? tr("Block this time") : tr("Reopen this time")}</button>}
        </div>)}
      </div>
    </div>
  );
}
