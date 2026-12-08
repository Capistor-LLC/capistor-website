import { useCallback, useEffect, useState } from "react";
import { useLocale } from "../i18n/locale";
import { api } from "./api";
import { Notice } from "./Shell";
import "./site-analytics.css";

type Page = {
  page: string; language: string; views: number; browsers: number; repeat_views: number;
  document_samples: number; document_p75_ms: number | null; ttfb_p75_ms: number | null;
  transition_samples: number; transition_p75_ms: number | null;
};
type Monitor = {
  target: string; checks: number; passed: number; failed: number; latency_p75_ms: number | null;
  last_checked_at: string | null; latest_outcome: string | null; covered_windows: number;
};
type Overview = {
  generated_at: string; window_days: number; views: number; browsers: number; returning_browsers: number;
  pages: Page[]; funnel: { event_type: string; events: number }[]; sources: { source: string; views: number }[];
  orders: { paid: number; completed: number }; monitors: Monitor[];
  expected_check_windows: number;
  failure_windows: { target: string; first_failed_at: string; last_failed_at: string; failed_checks: number; next_success_at: string | null }[];
  failed_checks: { target: string; outcome: string; http_status: number | null; elapsed_ms: number; observed_at: string }[];
};
const bilingual: Record<string, [string, string]> = {
  homepage: ["Homepage", "الصفحة الرئيسية"],
  catalogue: ["Catalogue API", "واجهة الكتالوج"],
  http_error: ["HTTP error", "خطأ HTTP"],
  unexpected_body: ["Unexpected response", "استجابة غير متوقعة"],
  timeout: ["Timed out", "انتهت المهلة"],
  network_error: ["Network failure", "تعذّر الاتصال"],
  product_click: ["Product selected", "اختيار منتج"],
  product_view: ["Service or product viewed", "مشاهدة خدمة أو منتج"],
  checkout_start: ["Checkout started", "بدء الدفع"],
  checkout_details: ["Order request saved", "حفظ طلب الشراء"],
  checkout_abandoned: ["Checkout left", "مغادرة صفحة الدفع"],
  policy_view: ["Policy viewed", "مشاهدة السياسة"],
  google_ads: ["Google Ads", "إعلانات Google"],
  google_referral: ["Google referrals", "الزيارات من Google"],
  direct: ["Direct / no referrer supplied", "مباشر أو بدون مصدر إحالة"],
  referral: ["External link", "رابط خارجي"], shared_link:["Shared link","رابط مشارك"],
  bing:["Bing","بينغ"], search:["Other search engines","محركات بحث أخرى"], email:["Email","البريد الإلكتروني"],
  linkedin:["LinkedIn","لينكدإن"], whatsapp:["WhatsApp","واتساب"], social:["Social media","التواصل الاجتماعي"],
  ai_referral:["AI assistants","مساعدات الذكاء الاصطناعي"], github:["GitHub","غيت هب"], fiverr:["Fiverr","فايفر"],
  qr:["QR code","رمز الاستجابة السريعة"], campaign:["Tagged campaign","حملة تسويقية"],
  other: ["Source not recorded at the time", "لم يُسجل المصدر حينها"],
};

export default function SiteAnalytics() {
  const ar = useLocale().lang === "ar";
  const t = (en: string, arabic: string) => ar ? arabic : en;
  const label = (key: string) => bilingual[key]?.[ar ? 1 : 0] ?? key;
  const number = new Intl.NumberFormat(ar ? "ar-AE" : "en-AE", { maximumFractionDigits: 1 });
  const timestamp = new Intl.DateTimeFormat(ar ? "ar-AE" : "en-AE", {
    timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short",
  });
  const milliseconds = (ms: number | null) => ms === null ? "—" : number.format(ms) + " ms";
  const [summary, setSummary] = useState<Overview>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    const abort = new AbortController();
    setLoading(true);
    setError(false);
    void api<Overview>("site-analytics").then(value => {
      if (!abort.signal.aborted) setSummary(value);
    }).catch(() => {
      if (!abort.signal.aborted) setError(true);
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, []);
  useEffect(load, [load]);
  return <div className="site-analytics">
    <section className="panel">
      <div className="site-analytics-heading">
        <div><h2>{t("Site analytics", "تحليلات الموقع")}</h2>
          <p>{t("Last 30 days · UAE time · Public site activity from consenting browsers.", "آخر 30 يومًا · توقيت الإمارات · نشاط الصفحات العامة من المتصفحات التي وافقت.")}</p>
        </div>
        <button className="small-button" type="button" disabled={loading} onClick={load}>{t("Refresh", "تحديث")}</button>
      </div>
      {loading && <p role="status">{t("Loading analytics…", "جارٍ تحميل التحليلات…")}</p>}
      {error && <Notice error>{t("Site analytics could not be loaded. Try again shortly.", "تعذّر تحميل التحليلات. يرجى المحاولة لاحقًا.")}</Notice>}
      {summary && <dl className="site-analytics-totals">
        <div><dt>{t("Page views", "مشاهدات الصفحات")}</dt><dd>{number.format(summary.views)}</dd></div>
        <div><dt>{t("Distinct browsers", "المتصفحات المختلفة")}</dt><dd>{number.format(summary.browsers)}</dd></div>
        <div><dt>{t("Browsers with repeat views", "المتصفحات التي كرّرت المشاهدة")}</dt><dd>{number.format(summary.returning_browsers)}</dd></div>
        <div><dt>{t("New orders now paid", "الطلبات الجديدة المدفوعة حاليًا")}</dt><dd>{number.format(summary.orders.paid)}</dd></div>
        <div><dt>{t("New orders now complete", "الطلبات الجديدة المكتملة حاليًا")}</dt><dd>{number.format(summary.orders.completed)}</dd></div>
      </dl>}
    </section>
    {summary && <>
      <section className="panel">
        <h2>{t("Public page activity and speed", "نشاط الصفحات العامة وسرعتها")}</h2>
        <p className="micro">{t(
          "Repeat views are views after the first recorded visit from the same browser to this page and language. The 75th percentile is the time 3 in 4 measured visits met or beat. Internal links report time to the next page paint, separately from full document loads.",
          "المشاهدات المتكررة هي كل مشاهدة بعد أول زيارة مسجلة من المتصفح نفسه للصفحة واللغة نفسيهما. المئين 75 هو الزمن الذي لم تتجاوزه ثلاث من كل أربع زيارات مقيسة. تُقاس الروابط الداخلية حتى ظهور الصفحة التالية، بصورة منفصلة عن تحميل المستند الكامل.",
        )}</p>
        {summary.pages.length ? <div className="site-analytics-scroll" role="region" aria-label={t("Page measurements", "قياسات الصفحات")} tabIndex={0}>
          <table>
            <thead><tr>
              <th scope="col">{t("Page", "الصفحة")}</th>
              <th scope="col">{t("Views", "المشاهدات")}</th>
              <th scope="col">{t("Repeat views", "المتكررة")}</th>
              <th scope="col">{t("Full load (p75)", "التحميل الكامل (المئين 75)")}</th>
              <th scope="col">{t("First byte (p75)", "أول بايت (المئين 75)")}</th>
              <th scope="col">{t("Internal link (p75)", "الرابط الداخلي (المئين 75)")}</th>
            </tr></thead>
            <tbody>{summary.pages.map(page => <tr key={page.language + page.page}>
              <th scope="row"><bdi>{page.language === "ar" ? "/ar" : ""}{page.page}</bdi></th>
              <td>{number.format(page.views)}</td>
              <td>{number.format(page.repeat_views)}</td>
              <td>{milliseconds(page.document_p75_ms)}<small>{number.format(page.document_samples)} {t("samples", "عينة")}</small></td>
              <td>{milliseconds(page.ttfb_p75_ms)}</td>
              <td>{milliseconds(page.transition_p75_ms)}<small>{number.format(page.transition_samples)} {t("samples", "عينة")}</small></td>
            </tr>)}</tbody>
          </table>
        </div> : <p>{t("Page measurements will appear after consented visits are recorded.", "ستظهر القياسات بعد تسجيل زيارات بموافقة الزوّار.")}</p>}
      </section>
      <div className="site-analytics-panels">
        <section className="panel">
          <h2>{t("Ordering activity", "نشاط الطلبات")}</h2>
          {summary.funnel.length ? <dl className="site-analytics-counts">{summary.funnel.map(step => <div key={step.event_type}>
            <dt>{label(step.event_type)}</dt><dd>{number.format(step.events)}</dd>
          </div>)}</dl> : <p>{t("No optional events recorded yet.", "لم تُسجّل أحداث اختيارية بعد.")}</p>}
        </section>
        <section className="panel">
          <h2>{t("Traffic sources", "مصادر الزيارات")}</h2>
          <p className="micro">{t("These are page views by arrival source. For links in messages, use ?utm_source=whatsapp or ?utm_source=email. Browsers can hide the referrer.", "المشاهدات حسب مصدر الوصول. أضف ?utm_source=whatsapp أو ?utm_source=email للروابط. قد يخفي المتصفح مصدر الإحالة.")}</p>
          {summary.sources.length ? <dl className="site-analytics-counts">{summary.sources.map(source => <div key={source.source}>
            <dt>{label(source.source)}</dt><dd>{number.format(source.views)}</dd>
          </div>)}</dl> : <p>{t("No consented traffic recorded yet.", "لم تُسجّل زيارات بموافقة بعد.")}</p>}
        </section>
      </div>
      <section className="panel">
        <h2>{t("Availability checks", "فحوصات التوافر")}</h2>
        <p className="micro">{t(
          "An external monitor attempts a check every 10 minutes. Percentages use checks actually recorded. Delayed or missed checks leave gaps, and failures indicate an observed issue rather than exact outage minutes.",
          "تحاول خدمة مراقبة خارجية إجراء فحص كل 10 دقائق. تُحسب النسب من الفحوصات المسجلة فعليًا. الفحوصات المتأخرة أو الفائتة تترك فجوات، والفشل يشير إلى مشكلة رُصدت دون قياس مدة الانقطاع بدقة.",
        )}</p>
        <div className="site-analytics-monitors">
          {summary.monitors.map(monitor => {
            const age = monitor.last_checked_at ? Date.parse(summary.generated_at) - Date.parse(monitor.last_checked_at) : Infinity;
            const status = age > 25 * 60 * 1000
              ? monitor.checks ? t("Recent check missing", "لا يوجد فحص حديث") : t("Awaiting first check", "بانتظار أول فحص")
              : monitor.latest_outcome === "ok" ? t("Last check passed", "نجح آخر فحص") : t("Last check failed", "فشل آخر فحص");
            return <article key={monitor.target}>
              <h3>{label(monitor.target)}</h3><p><strong>{status}</strong></p>
              {monitor.checks > 0 && <p>{number.format(100 * monitor.passed / monitor.checks)}% {t("passed", "نجحت")} · {number.format(monitor.passed)}/{number.format(monitor.checks)} {t("checks", "فحص")} · {number.format(monitor.failed)} {t("failed", "فشل")}</p>}
              <p className="micro">{t("Coverage", "التغطية")} {number.format(monitor.covered_windows)}/{number.format(summary.expected_check_windows)} {t("completed 10-minute windows checked", "فترة مكتملة من عشر دقائق فُحصت")}</p>
              {monitor.last_checked_at && <p className="micro">{timestamp.format(new Date(monitor.last_checked_at))} · {t("Response p75", "زمن الاستجابة (المئين 75)")} {milliseconds(monitor.latency_p75_ms)}</p>}
            </article>;
          })}
        </div>
        {summary.failure_windows.length > 0 && <>
          <h3>{t("Observed interruptions", "الانقطاعات المرصودة")}</h3>
          <ul>{summary.failure_windows.map(window => <li key={window.target + window.first_failed_at}>
            <strong>{label(window.target)}.</strong>{" "}
            {t("First failure", "أول فشل")} {timestamp.format(new Date(window.first_failed_at))} ·{" "}
            {t("Last failure", "آخر فشل")} {timestamp.format(new Date(window.last_failed_at))} ·{" "}
            {window.next_success_at ? t("Next successful check", "الفحص الناجح التالي") + " " + timestamp.format(new Date(window.next_success_at)) : t("Recovery time unknown", "وقت استعادة الخدمة غير معروف")}
          </li>)}</ul>
        </>}
        {summary.failed_checks.length > 0 && <>
          <h3>{t("Recent failed checks", "آخر الفحوصات الفاشلة")}</h3>
          <ul>{summary.failed_checks.map((check, index) =>
            <li key={check.observed_at + check.target + index}>{timestamp.format(new Date(check.observed_at))} · {label(check.target)} · {label(check.outcome)} {check.http_status ?? ""}</li>
          )}</ul>
        </>}
      </section>
    </>}
  </div>;
}
