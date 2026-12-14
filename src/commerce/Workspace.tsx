import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale } from "../i18n/locale";
import "./workspace.css";

const sections = [
  [
    "Daily work",
    "العمل اليومي",
    ["today", "orders", "calendar", "event accounts", "printing", "customers"],
  ],
  [
    "Business",
    "الأعمال",
    ["products", "promotion codes", "customer feedback", "site analytics"],
  ],
  [
    "Settings",
    "الإعدادات",
    ["notifications", "company & payments", "staff access", "legal templates"],
  ],
] as const;
const tools: Record<string, [string, string, string, string, string, string]> =
  {
    printing: [
      "3D printing",
      "الطباعة ثلاثية الأبعاد",
      "Plan print jobs, check which rolls to buy and log your remaining filament.",
      "راجع طلبات الطباعة والشراء وسجّل الكمية المتبقية من الخيوط.",
      "spools filament inventory Gold PETG Prusa MK3S rolls materials طباعة",
      "M3 7 12 2 21 7 12 12Z M3 7v10l9 5 9-5V7M12 12v10",
    ],
    today: [
      "Today",
      "اليوم",
      "Start with replies, deadlines and your next call.",
      "راجع الردود والمواعيد والمهام القادمة.",
      "urgent tasks due plans schedule inbox",
      "M3 4h7v7H3zM14 4h7v4h-7zM14 12h7v8h-7zM3 15h7v5H3z",
    ],
    orders: [
      "Projects & orders",
      "المشاريع والطلبات",
      "Open an order to manage its files, messages, hours, checkpoints or parts list.",
      "اختر طلباً لإدارة ملفاته ورسائله وساعاته ومراحل العمل وقائمة القطع.",
      "bom parts time tracking hours work payment draft quote checklist design revision prototype upload ملفات فاتورة عرض سعر قطع",
      "M3 6h7l2 2h9v12H3zM3 11h18",
    ],
    calendar: [
      "Calendar",
      "التقويم",
      "See the next appointment or select a date to change a booking.",
      "شاهد الموعد التالي أو اختر تاريخاً لتعديل الحجز.",
      "bookings calls reschedule move appointments meetings slots availability حجز مكالمة موعد",
      "M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M8 15h2M14 15h2",
    ],
    "event accounts": [
      "Events & invoices",
      "الفعاليات والفواتير",
      "Choose a project to track visits, expenses and payments, print invoices or share a read-only report.",
      "اختر مشروعاً لتسجيل الزيارات والمصاريف والدفعات وطباعة الفواتير ومشاركة التقرير.",
      "invoice event expenses payments register day call out receipt account draft balance refund costing files PDF فاتورة إيصال مصاريف فعاليات",
      "M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h6M9 16h3",
    ],
    customers: [
      "Customers",
      "العملاء",
      "Check contact information and find a customer’s orders.",
      "اطّلع على بيانات التواصل وطلبات العميل.",
      "contact client people phone email",
      "M16 21v-2a6 6 0 0 0-12 0v2M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4q6 3 0 7M18 14q4 2 3 7",
    ],
    products: [
      "Services & shop",
      "الخدمات والمتجر",
      "Manage public listings, prices and what each service includes.",
      "أدر الخدمات والمنتجات والأسعار وما تتضمنه.",
      "products catalogue price digital sell publish عروض سعر",
      "M3 7l9-5 9 5-9 5zM3 7v10l9 5 9-5V7M12 12v10",
    ],
    "promotion codes": [
      "Discounts",
      "الخصومات",
      "Create a code, set eligibility and review redemptions.",
      "أنشئ رمز خصم وحدد شروطه وراجع استخدامه.",
      "promo coupon vouchers discount codes offer قسيمة كود",
      "M5 19 19 5M9 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    ],
    "customer feedback": [
      "Reviews",
      "التقييمات",
      "Read client ratings and private feedback.",
      "راجع تقييمات العملاء وملاحظاتهم الخاصة.",
      "testimonial feedback stars customer satisfaction",
      "M12 3l3 6 6 1-4.5 4.5 1 6.5-5.5-3-5.5 3 1-6.5L3 10l6-1z",
    ],
    "site analytics": [
      "Site analytics",
      "تحليلات الموقع",
      "Check traffic sources, popular pages and site performance.",
      "راقب مصادر الزيارات والصفحات الشائعة وأداء الموقع.",
      "visits marketing statistics performance Google SEO speed uptime",
      "M3 3v18h18M8 16V9m5 7V5m5 11v-4",
    ],
    notifications: [
      "Email activity",
      "سجل البريد",
      "Check delivery status and investigate queued or failed messages.",
      "راجع حالة التسليم والرسائل المعلّقة أو المتعثرة.",
      "zoho smtp email mail notification queue outbox retry رسائل",
      "M3 5h18v14H3zM3 6l9 7 9-7",
    ],
    "company & payments": [
      "Company & payments",
      "الشركة والمدفوعات",
      "Review business details, payment setup and tax settings.",
      "راجع بيانات الشركة وإعدادات الدفع والضرائب.",
      "stripe currency VAT billing tax address payment setup bank",
      "M3 5h18v14H3zM3 10h18M7 15h4",
    ],
    "staff access": [
      "Staff access",
      "صلاحيات الفريق",
      "Check who has access to the workspace and their role.",
      "تحقق من صلاحيات أعضاء الفريق وأدوارهم.",
      "permissions accounts employee rights user role admin MFA security",
      "M12 2l8 4v6q-1 6-8 10-7-4-8-10V6zM9 12l2 2 4-5",
    ],
    "legal templates": [
      "Agreements",
      "الاتفاقيات",
      "Review the templates used for project agreements.",
      "راجع نماذج اتفاقيات المشاريع.",
      "nda legal terms templates contracts documents confidentiality scope",
      "M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h5",
    ],
  };
export function Workspace({
  tabs,
  tab,
  select,
  toolsMenu,
  children,
}: {
  tabs: string[];
  tab: string;
  select: (t: string) => void;
  toolsMenu: ReactNode;
  children: ReactNode;
}) {
  const ar = useLocale().lang === "ar";
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  const [query, search] = useState(""),
    [open, expand] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    title = useRef<HTMLHeadingElement>(null);
  const results = tabs.filter((key) =>
    [key, ...tools[key].slice(0, 5)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const current = tools[tab];
  function go(key: string) {
    if (!tabs.includes(key)) return;
    search("");
    expand(false);
    select(key);
    requestAnimationFrame(() => {
      title.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        expand(true);
        requestAnimationFrame(() => input.current?.focus());
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const label = (key: string) => tools[key][ar ? 1 : 0];
  return (
    <div className="desk">
      <aside className={"desk-rail" + (open ? " expanded" : "")}>
        <button
          className="desk-toggle"
          aria-controls="desk-tools"
          aria-expanded={open}
          onClick={() => expand(!open)}
        >
          {t("Workspace", "مساحة العمل")} / {label(tab)}{" "}
          <span>
            {open ? t("Close", "إغلاق") : t("All tools", "كل الأدوات")}{" "}
            {open ? "−" : "+"}
          </span>
        </button>
        <div id="desk-tools">
          <div className="desk-brand">
            {t("Staff workspace", "مساحة الفريق")}
          </div>
          <label className="desk-search">
            <input
              ref={input}
              type="search"
              aria-label={t("Find a tool", "ابحث عن أداة")}
              placeholder={t("Find a tool…", "ابحث عن أداة…")}
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && results.length) go(results[0]);
                if (e.key === "Escape") search("");
              }}
            />
            {!query && <kbd>⌘ K</kbd>}
          </label>
          <nav aria-label={t("Business sections", "أقسام الأعمال")}>
            {sections.map(([en, arabic, keys]) => {
              const matches = keys.filter((k) => results.includes(k));
              return matches.length ? (
                <div key={en}>
                  <p>{t(en, arabic)}</p>
                  {matches.map((k) => (
                    <button
                      key={k}
                      aria-current={tab === k ? "page" : undefined}
                      onClick={() => go(k)}
                    >
                      <svg
                        width="19"
                        height="19"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        stroke="currentColor"
                        fill="none"
                      >
                        <path d={tools[k][5]} />
                      </svg>
                      <span>
                        {label(k)}
                        {query && <small>{tools[k][ar ? 3 : 2]}</small>}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null;
            })}
            {!results.length && (
              <p role="status">
                {t(
                  "No matches. Try “calendar” or “orders”.",
                  "لا توجد نتائج. جرّب التقويم أو الطلبات.",
                )}
              </p>
            )}
          </nav>
        </div>
      </aside>
      <section className="desk-main">
        <header className="desk-header">
          <div>
            <h1 tabIndex={-1} ref={title}>
              {label(tab)}
            </h1>
            <p>{current[ar ? 3 : 2]}</p>
          </div>
          {toolsMenu && (
            <details>
              <summary>{t("Website tools", "أدوات الموقع")}</summary>
              <div>{toolsMenu}</div>
            </details>
          )}
        </header>
        {tab === "today" && (
          <div className="desk-shortcuts">
            {["orders", "calendar", "event accounts"]
              .filter((k) => tabs.includes(k))
              .map((k) => (
                <button key={k} onClick={() => go(k)}>
                  {k === "orders"
                    ? t("Open a project", "فتح مشروع")
                    : k === "calendar"
                      ? t("Manage bookings", "إدارة الحجوزات")
                      : t("Visits & invoices", "زيارة أو فاتورة")}{" "}
                  <span>{ar ? "←" : "→"}</span>
                </button>
              ))}
          </div>
        )}
        {children}
      </section>
    </div>
  );
}
