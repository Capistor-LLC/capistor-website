import { useCopy, useLocale, localizedPath } from "../i18n/locale";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { forgetSource } from "./attribution";
import { trackJourney } from "./api";
import { analyticsPath } from "./analyticsPaths";

const preferenceKey = "capistor-analytics-consent";
const measurement = import.meta.env.VITE_GA_MANUAL_ONLY === "true"
  ? import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined
  : undefined;
type AnalyticsWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };

function storedPreference() {
  try { return typeof window === "undefined" ? null : localStorage.getItem(preferenceKey); }
  catch { return null; }
}
function disableGoogle(disabled: boolean) {
  if (measurement) (window as unknown as Record<string, unknown>)[`ga-disable-${measurement}`] = disabled;
}
function googlePageView(path: string) {
  if (!measurement || !/^G-[A-Z0-9]+$/.test(measurement)) return;
  disableGoogle(false);
  const analytics = window as AnalyticsWindow;
  const url = window.location.origin + path;
  if (!analytics.gtag) {
    analytics.dataLayer = analytics.dataLayer || [];
    analytics.gtag = function () {
      // Google's queue expects an arguments object.
      // eslint-disable-next-line prefer-rest-params
      analytics.dataLayer!.push(arguments);
    };
    analytics.gtag("js", new Date());
    analytics.gtag("config", measurement, {
      send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
      page_location: url, page_referrer: "",
    });
    const script = document.createElement("script");
    script.src = `https://www.googletagmanager.com/gtag/js?id=${measurement}`;
    script.async = true;
    document.head.appendChild(script);
  }
  analytics.gtag("event", "page_view", {
    page_location: url, page_path: path, page_referrer: "",
  });
}

let nextRoute: { path: string; start: number } | undefined;
let lastView: string | undefined;
let documentTimingSent = false;

// Observe ordinary same-origin links only. No click text, query values or
// form inputs are collected. Rendering and full document loads are distinct.
function markTransition(event: MouseEvent) {
  if (event.button !== 0 || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(anchor instanceof HTMLAnchorElement) || anchor.download || (anchor.target && anchor.target !== "_self")) return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin === window.location.origin && url.pathname !== window.location.pathname && analyticsPath(url.pathname)) {
    nextRoute = { path: url.pathname, start: performance.now() };
  }
}
function afterPaint(run: () => void) {
  let painted = 0;
  const next = requestAnimationFrame(() => { painted = requestAnimationFrame(run); });
  return () => {
    cancelAnimationFrame(next);
    if (painted) cancelAnimationFrame(painted);
  };
}
function documentTiming(path: string) {
  if (documentTimingSent || typeof performance.getEntriesByType !== "function") return;
  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (!nav || new URL(nav.name).pathname !== path) return;
  let timer = 0;
  const report = () => {
    // loadEventEnd is populated after the load event's handlers return.
    timer = window.setTimeout(() => {
      if (documentTimingSent || window.location.pathname !== path ||
          !Number.isFinite(nav.loadEventEnd) || nav.loadEventEnd <= 0 || nav.loadEventEnd > 120_000) return;
      documentTimingSent = true;
      const elapsed = Math.round(nav.loadEventEnd);
      const ttfb = Math.round(nav.responseStart);
      void trackJourney("document_load", { elapsed_ms: elapsed, ...(ttfb >= 1 && ttfb <= elapsed ? { ttfb_ms: ttfb } : {}) });
    }, 0);
  };
  if (document.readyState === "complete") report();
  else window.addEventListener("load", report, { once: true });
  return () => {
    clearTimeout(timer);
    window.removeEventListener("load", report);
  };
}

export default function Analytics() {
  const tr = useCopy();
  const location = useLocation();
  const pagePath = localizedPath(location.pathname, useLocale().lang);
  const permittedPath = Boolean(analyticsPath(pagePath));
  const [reopened, setReopened] = useState(false);
  const [choice, setChoice] = useState(storedPreference);
  const reportDocumentTiming = useRef(choice === "granted");
  useEffect(() => {
    const reset = () => {
      try { localStorage.removeItem(preferenceKey); } catch { /* Storage is optional. */ }
      disableGoogle(true);
      setChoice(null);
      setReopened(true);
    };
    const changed = (e: StorageEvent) => {
      if (e.key !== preferenceKey && e.key !== null) return;
      const current = storedPreference();
      disableGoogle(current !== "granted");
      setChoice(current);
    };
    window.addEventListener("analytics:preferences", reset);
    window.addEventListener("storage", changed);
    return () => {
      window.removeEventListener("analytics:preferences", reset);
      window.removeEventListener("storage", changed);
    };
  }, []);
  useEffect(() => {
    if (choice !== "granted") return;
    const pop = () => {
      const path = window.location.pathname;
      if (analyticsPath(path)) nextRoute = { path, start: performance.now() };
    };
    document.addEventListener("click", markTransition, true);
    window.addEventListener("popstate", pop, true);
    return () => {
      document.removeEventListener("click", markTransition, true);
      window.removeEventListener("popstate", pop, true);
    };
  }, [choice]);
  useEffect(() => {
    if (choice !== "granted" || !permittedPath) {
      lastView = undefined;
      nextRoute = undefined;
      return;
    }
    const view = location.key + pagePath;
    if (lastView !== view) {
      lastView = view;
      void trackJourney("visit");
      googlePageView(pagePath);
    }
    const transition = nextRoute?.path === pagePath ? nextRoute : undefined;
    nextRoute = undefined;
    if (transition) return afterPaint(() => {
      const elapsed = Math.round(performance.now() - transition.start);
      if (window.location.pathname === transition.path && elapsed > 0 && elapsed <= 120_000)
        void trackJourney("route_transition", { elapsed_ms: elapsed });
    });
    if (reportDocumentTiming.current) return documentTiming(pagePath);
  }, [choice, location.key, pagePath, permittedPath]);
  function decide(value: string) {
    try { localStorage.setItem(preferenceKey, value); } catch { /* Storage is optional. */ }
    disableGoogle(value !== "granted");
    if (value === "denied") {
      forgetSource();
      try {
        localStorage.removeItem("capistor-anonymous-id");
        localStorage.removeItem("capistor-analytics-browser");
      } catch { /* Storage is optional. */ }
    }
    setChoice(value);
    setReopened(false);
  }
  if (choice || (!reopened && !permittedPath)) return null;
  return (
    <aside className="consent-banner" aria-label={tr("Analytics preference")}>
      <p>{tr("Allow optional analytics on how you found the site, browsing and checkout? Your brief, files and payment details stay private.")}</p>
      <div className="actions">
        <button onClick={() => decide("granted")}>{tr("Allow analytics")}</button>
        <button onClick={() => decide("denied")}>{tr("No thanks")}</button>
      </div>
    </aside>
  );
}
