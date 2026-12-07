// Read-only release checks. Does not sign in, pay, submit briefs or send mail.
// After building, run locally with node scripts/check-public-release.mjs
// or verify production after rollout with node scripts/check-public-release.mjs --live
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const live = process.argv.includes("--live");
const origin = "https://capistortechnologies.com";
async function read(path, status = 200) {
  assert(path.startsWith("/") && !path.includes("..") && !path.startsWith("//"));
  if (!live) return readFile("dist"+path+(path.endsWith(".xml") ? "" : path==="/" ? "index.html" : "/index.html"),"utf8");
  const response = await fetch(origin+path,{redirect:"manual", signal: AbortSignal.timeout(15000)});
  assert.equal(response.status,status,path+" status "+response.status);
  const privatePage=/^\/(?:ar\/)?(brief|checkout|portal|staff|login|admin|api)(\/|$)/.test(path);
  if (privatePage || status===404) assert.match(response.headers.get("x-robots-tag")??"",/noindex/,path);
  else assert.doesNotMatch(response.headers.get("x-robots-tag")??"",/noindex/,path);
  return response.text();
}
const sitemap = await read("/sitemap.xml");
const routes = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>{
  const url=new URL(m[1]);assert.equal(url.origin,origin);return url.pathname;
});
assert.equal(routes.length,new Set(routes).size);
for(const path of ["/","/services","/services/electronics-prototype-development","/services/custom-pcb-design","/work/race-timing-pcb","/work/smart-cube-ble","/legal/privacy"]) assert(routes.includes(path),path);
for(const path of routes){
  const html=await read(path);
  const arabic=/^\/ar(\/|$)/.test(path);
  const en=arabic?path.slice(3)||"/":path, ar=en==="/"?"/ar":"/ar"+en;
  assert(routes.includes(en)&&routes.includes(ar),"Missing language pair "+path);
  assert(html.includes(arabic?'<html lang="ar" dir="rtl">':'<html lang="en">'),path+" language");
  assert(!/[\0\ufffd]/.test(html),path+" broken Unicode");
  if(arabic)assert(/<h1\b[^>]*>[^]*?[\u0621-\u064a][^]*?<\/h1>/.test(html),path+" Arabic heading");
  for (const [locale,alternate] of [["en",en],["ar",ar],["x-default",en]]) {
    assert(html.includes('hrefLang="'+locale+'" href="'+origin+alternate+'"'),path+" alternate "+locale);
  }
  assert(html.includes('rel="canonical" href="'+origin+path+'"'),"Invalid canonical for "+path);
  assert.equal((html.match(/<h1[\s>]/g)||[]).length,1,path+" heading");
  assert(!html.includes("bzkmfhjsqcttyrvbasjj"),"Staging configuration on "+path);
  for(const [,json] of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)) JSON.parse(json);
  for(const [,src] of html.matchAll(/(?:<img [^>]*?src|property="og:image" content)="([^"]+)"/g)){
    const url=new URL(src,origin);
    if(url.origin===origin){
      const p=decodeURIComponent(url.pathname);
      assert(!p.includes(".."));
      await readFile("dist"+p);
    }
  }
}
if(live){
  for(const p of ["/brief","/login","/staff","/admin/commerce","/portal","/checkout/electronics-prototype-development"]) { await read(p); await read("/ar"+p); }
  await read("/api/commerce?action=orders",401);
  await read("/api/commerce?action=admin",401);
  await read("/invalid-capistor-route",404);
  await read("/ar/invalid-capistor-route",404);
  await read("/services/invalid-capistor-route",404);
  assert(JSON.parse(await read("/api/commerce?action=catalog")).available);
  const times=JSON.parse(await read("/api/commerce?action=consultation-preview"));
  assert(Array.isArray(times) && times.length<=3 && times.every(s=>typeof s==="string"&&Number.isFinite(Date.parse(s))));
}
console.log((live?"Production":"Build")+" verified: "+routes.length+" sitemap pages.");
