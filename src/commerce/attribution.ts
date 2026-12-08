// Reduce attribution to a small vocabulary before any persistence. No URL, query,
// click identifier, or arbitrary UTM value may leave this function.
export const sourceCategories = ["google_ads","google_referral","search","bing","direct","referral",
  "email","whatsapp","linkedin","social","campaign","shared_link","ai_referral","qr","github","fiverr"] as const;
type Source = typeof sourceCategories[number];
export function googleSource(query: string, referrer: string) {
  const p=new URLSearchParams(query);
  const google=/^(google|googleads|adwords)$/i.test(p.get("utm_source") || "");
  if (["gclid","gbraid","wbraid"].some(k=>p.get(k)) ||
    (google && /^(cpc|ppc|paidsearch|paid_search|paid)$/i.test(p.get("utm_medium") || ""))) return "google_ads";
  if (google) return "google_referral";
  try {
    if (/^(?:(?:www|m|maps|search)\.)?google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/.test(new URL(referrer).hostname)) return "google_referral";
  } catch { /* empty referrer */ }
  return "";
}
export function classifySource(query:string, referrer:string, ownHost="capistortechnologies.com"):Source {
  const p=new URLSearchParams(query);
  const tag=(p.get("utm_source")||"").trim().toLowerCase();
  const medium=(p.get("utm_medium")||"").trim().toLowerCase();
  const google=googleSource(query,"");
  if(google)return google;
  if(p.get("msclkid"))return "bing";
  if(p.get("fbclid"))return "social";
  if(medium==="email"||["newsletter","email","zoho"].includes(tag))return "email";
  if(medium==="qr"||tag==="qr")return "qr";
  const categories:Record<string,Source>={whatsapp:"whatsapp",linkedin:"linkedin",facebook:"social",instagram:"social",x:"social",twitter:"social",youtube:"social",reddit:"social",tiktok:"social",bing:"bing",github:"github",fiverr:"fiverr",chatgpt:"ai_referral",perplexity:"ai_referral",share:"shared_link",link:"shared_link"};
  if(Object.prototype.hasOwnProperty.call(categories,tag))return categories[tag];
  if(tag||medium||p.get("utm_campaign"))return "campaign";
  if(googleSource("",referrer))return "google_referral";
  try {
    const url=new URL(referrer);
    const host=url.hostname.toLowerCase();
    const matches=(...domains:string[])=>domains.some(name=>host===name||host.endsWith("."+name));
    if(!/^https?:$/.test(url.protocol)||matches(ownHost,"capistortechnologies.com","stripe.com","accounts.google.com","supabase.co"))return "direct";
    if(matches("bing.com"))return "bing";
    if(matches("duckduckgo.com","yahoo.com","brave.com","ecosia.org","baidu.com","yandex.com","yandex.ru"))return "search";
    if(matches("mail.google.com","outlook.live.com","outlook.office.com","mail.zoho.com"))return "email";
    if(matches("whatsapp.com","wa.me"))return "whatsapp";
    if(matches("linkedin.com","lnkd.in"))return "linkedin";
    if(matches("github.com","fiverr.com"))return matches("github.com")?"github":"fiverr";
    if(matches("chatgpt.com","chat.openai.com","perplexity.ai","claude.ai","gemini.google.com","copilot.microsoft.com"))return "ai_referral";
    if(matches("facebook.com","instagram.com","t.co","x.com","twitter.com","youtube.com","tiktok.com","reddit.com","threads.net","pinterest.com"))return "social";
    return "referral";
  }catch{return "direct";}
}
const key="capistor:search-source";
// A visitor can navigate before giving consent. Remember only the landing category in memory.
const landing=typeof window==="undefined" ? "direct" : classifySource(window.location.search,document.referrer,window.location.hostname);
export function forgetSource() {try{sessionStorage.removeItem(key);}catch{/* optional */}}
export function searchSource() {
  try {
    if(localStorage.getItem("capistor-analytics-consent")!=="granted")return "";
    const saved=JSON.parse(sessionStorage.getItem(key)||"null");
    if(landing==="direct"&&saved?.expires>Date.now()&&sourceCategories.includes(saved.source))return String(saved.source);
    sessionStorage.setItem(key,JSON.stringify({source:landing,expires:Date.now()+3600000}));
  } catch { /* Storage may be unavailable. */ }
  return landing;
}
