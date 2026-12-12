import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnv } from "vite";
const env = { ...loadEnv("production", process.cwd(), ""), ...process.env };
const useStaging = env.VITE_PAYMENT_MODE === "test";
const contentUrl = (useStaging && env.VITE_STAGING_SUPABASE_URL) || env.VITE_SUPABASE_URL;
const contentKey = (useStaging && env.VITE_STAGING_SUPABASE_ANON_KEY) || env.VITE_SUPABASE_ANON_KEY;
const { render } = await import("../.local/ssr/entry-server.js");
const template = readFileSync("dist/index.html", "utf8");
async function published(table) {
  if (!contentUrl || !contentKey) return [];
  try {
    const res = await fetch(
      `${contentUrl}/rest/v1/${table}?select=*&${table === "shop_items" ? "published" : "is_published"}=eq.true`,
      {
        headers: {
          apikey: contentKey,
          ...(!contentKey.startsWith("sb_")
            ? { Authorization: `Bearer ${contentKey}` }
            : {}),
        },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!res.ok) {
      console.warn(
        `Public ${table} unavailable during prerender (${res.status}).`,
      );
      return [];
    }
    return await res.json();
  } catch {
    console.warn(`Public ${table} unavailable during prerender.`);
    return [];
  }
}
const [items, posts] = await Promise.all([
  published("shop_items"),
  published("blog_posts"),
]);
if (env.PUBLIC_INDEXING === "true" && !items.some(i=>i.slug==="custom-pcb-design")) throw Error("Refusing to publish a missing production catalogue");
const validSlug = (s) =>
  typeof s === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);
const routes = new Set([
  "/",
  "/services",
  "/services/3d-printing",
  "/shop",
  "/work",
  "/work/race-timing-pcb",
  "/work/smart-cube-ble",
  "/cv",
  "/legal/privacy",
  "/legal/refunds",
  "/legal/terms",
  "/services/electronics-prototype-development",
  "/about",
  "/journal",
  "/services/hardware-idea-review",
  "/services/pcb-pre-order-review",
  "/services/custom-pcb-design",
  "/journal/hardware-idea-review-guide",
  "/journal/better-hardware-project-brief",
  "/journal/pcb-review-before-manufacturing",
  "/journal/buying-digital-engineering-files",
  ...items
    .filter((i) => validSlug(i.slug))
    .map((i) => `/${i.kind === "service" ? "services" : "shop"}/${i.slug}`),
  ...posts.filter((p) => validSlug(p.slug)).map((p) => `/blog/${p.slug}`),
]);
for (const path of [...routes]) routes.add(path==="/" ? "/ar" : "/ar"+path);
let business;
if (!useStaging && env.PUBLIC_INDEXING==="true") {
  const response=await fetch("https://capistortechnologies.com/api/commerce?action=catalog",{signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw Error("Public policy snapshot unavailable");
  const result=await response.json();
  const {terms,privacy,refund_policy,legal_approved}= (result.data??result).business;
  business={terms,privacy,refund_policy,legal_approved};
}
for (const route of routes) {
  const { html, head } = await render(route, { items, posts, business });
  // Never insert raw CMS strings as executable markup. Only include public catalogue rows.
  const snapshot = '<script id="public-catalog" type="application/json">'+JSON.stringify({items,business}).replace(/</g,"\\u003c")+'</script>';
  const dir = resolve("dist", "." + route);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(
    resolve(dir, "index.html"),
    (route.startsWith("/ar")?template.replace('<html lang="en">','<html lang="ar" dir="rtl">'):template).replace("<!--app-head-->", () => head+snapshot).replace("<!--app-html-->", () => html),
  );
}
writeFileSync(
  "dist/app.html",
  template.replace("<!--app-head-->", "<title>Capistor Technologies</title>"),
);
writeFileSync(
  "dist/sitemap.xml",
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [...routes]
      .map((r) => `<url><loc>https://capistortechnologies.com${r}</loc></url>`)
      .join("\n") +
    "\n</urlset>",
);
console.log(
  `Prerendered ${routes.size} public pages, including ${posts.length} CMS articles and ${items.length} catalogue items.`,
);
