// Store only the source category in this tab. Never retain ad identifiers or raw URLs.
export function googleSource(query: string, referrer: string) {
  const p = new URLSearchParams(query);
  const google = p.get("utm_source")?.toLowerCase() === "google";
  if (p.has("gclid") || p.has("gbraid") || p.has("wbraid") ||
    (google && /^(cpc|ppc|paidsearch|paid_search)$/i.test(p.get("utm_medium") || ""))) return "google_ads";
  try {
    if (/^(www\.)?google\.(com|ae|co\.uk|com\.au|de|fr|nl|it|es|ca|co\.in)$/.test(new URL(referrer).hostname)) return "google_referral";
  } catch { /* No referrer */ }
  return google ? "google_referral" : "";
}
const key="capistor:search-source";
export function forgetSource() {
  try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
}
export function searchSource() {
  try {
    if (localStorage.getItem("capistor-analytics-consent") !== "granted") return "";
    const source=googleSource(window.location.search,document.referrer);
    const saved=JSON.parse(sessionStorage.getItem(key)||"null");
    if(source && (!saved || saved.expires<Date.now() || source==="google_ads")){
      sessionStorage.setItem(key,JSON.stringify({source,expires:Date.now()+3600000}));
      return source;
    }
    if(saved?.expires>Date.now() && ["google_ads","google_referral"].includes(saved.source)) return saved.source;
  } catch { /* Storage is optional. */ }
  return "";
}
