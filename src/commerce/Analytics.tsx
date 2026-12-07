import {useCopy,useLocale,localizedPath} from "../i18n/locale";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import {forgetSource} from "./attribution";
import { trackJourney } from "./api";

// Enable only after turning off Enhanced Measurement in the GA4 stream.
const measurement =
  import.meta.env.VITE_GA_MANUAL_ONLY === "true"
    ? (import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined)
    : undefined;
type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};
const publicPath = (path: string) =>
  !/^\/(portal|admin|login|api|staff|checkout|brief)(\/|$)/.test(path);

export default function Analytics() {
  const tr=useCopy();
  const location = useLocation();
  const pagePath=localizedPath(location.pathname,useLocale().lang);
  const [reopened,setReopened]=useState(false);
  const [choice, setChoice] = useState<string | null>(() => {
    try {
      return typeof window === "undefined"
        ? null
        : localStorage.getItem("capistor-analytics-consent");
    } catch {
      return null;
    }
  });
  useEffect(() => {
    const reset = () => { setChoice(null); setReopened(true); };
    window.addEventListener("analytics:preferences", reset);
    return () => window.removeEventListener("analytics:preferences", reset);
  }, []);
  useEffect(() => {
    const permitted = choice === "granted" && publicPath(location.pathname);
    if (!permitted) return;
    void trackJourney("visit");
    if (!measurement || !/^G-[A-Z0-9]+$/.test(measurement)) return;
    (window as unknown as Record<string, unknown>)[`ga-disable-${measurement}`] = false;
    const w = window as AnalyticsWindow;
    if (!w.gtag) {
      w.dataLayer = w.dataLayer || [];
      // Google's gtag queue consumes arguments objects rather than event arrays.
      w.gtag = function () {
        // eslint-disable-next-line prefer-rest-params
        w.dataLayer!.push(arguments);
      };
      w.gtag("js", new Date());
      w.gtag("config", measurement, {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        page_location: window.location.origin + pagePath,
        page_referrer: "",
      });
      const script = document.createElement("script");
      script.src = `https://www.googletagmanager.com/gtag/js?id=${measurement}`;
      script.async = true;
      document.head.appendChild(script);
    }
    w.gtag("event", "page_view", {
      page_location: window.location.origin + pagePath,
      page_path: pagePath,
      page_title: document.title,
      page_referrer: "",
    });
  }, [choice, location.pathname,pagePath]);
  function decide(value: string) {
    try {
      localStorage.setItem("capistor-analytics-consent", value);
    } catch {
      /* The preference still applies to the current visit. */
    }
    if (measurement)
      (window as unknown as Record<string, unknown>)[
        `ga-disable-${measurement}`
      ] = value !== "granted";
    if (value === "denied") {
      forgetSource();
      try {localStorage.removeItem("capistor-anonymous-id")} catch { /* Storage is optional. */ }
    }
    setChoice(value);
    setReopened(false);
  }
  if (choice || (!reopened && !publicPath(location.pathname))) return null;
  return (
    <aside className="consent-banner" aria-label={tr("Analytics preference")}>
      <p>
        {tr("Allow optional analytics on Google referrals, browsing and checkout? Your brief, files and payment details stay private.")}
      </p>
      <div className="actions">
        <button onClick={() => decide("granted")}>{tr("Allow analytics")}</button>
        <button onClick={() => decide("denied")}>{tr("No thanks")}</button>
      </div>
    </aside>
  );
}
