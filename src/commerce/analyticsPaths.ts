const publicPages = new Set([
  "/", "/services", "/shop", "/work", "/about", "/journal", "/cv",
  "/legal/terms", "/legal/privacy", "/legal/refunds", "/legal/company", "/legal/license",
]);

/** Accept only the site's public route patterns. Never use a query string, fragment or referrer URL. */
export function analyticsPath(path: string, checkout = false) {
  if (!path.startsWith("/") || path.length > 155 || /[^a-z0-9/-]/.test(path)) return null;
  const arabic = /^\/ar(?=\/|$)/.test(path);
  const pathname = (arabic ? path.slice(3) : path).replace(/\/$/, "") || "/";
  const lang = arabic ? "ar" : "en";
  if (publicPages.has(pathname)) return { pathname, lang };
  const page = pathname.match(/^\/(services|shop|work|journal|blog)\/([a-z0-9-]{1,120})$/);
  if (page) return { pathname, lang, section: page[1], slug: page[2] };
  if (checkout) {
    const offer = pathname.match(/^\/checkout\/([a-z0-9-]{1,120})$/);
    if (offer) return { pathname: "/checkout", lang, section: "checkout", slug: offer[1] };
  }
  return null;
}
