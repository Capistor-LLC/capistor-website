import { projectMedia } from "../server/event-media.ts";
import { invoiceReminders } from "../server/event-reminders.ts";
import { assessSessions } from "../server/session-review.ts";
import { suggest } from "../server/intake.ts";
import { createServer } from 'node:http';
import { handleAsNodeRequest } from 'cloudflare:node';
import handler from '../server/handler.ts';
import { database } from '../server/runtime.ts';
import { reconcileCallCheckouts, reconcileCouponCheckouts } from '../server/payments.ts';
import { retryPendingNotifications } from '../server/notifications.ts';
import { refreshCallCalendar, replenishConsultationSlots } from '../server/scheduling.ts';
import { reconcileHourlyTimers } from '../server/hourly.ts';
import { notifyOwner } from '../server/owner-alerts.ts';
import { purgeWebsiteObservations } from '../server/analytics.ts';
import vercelConfig from '../vercel.json';

createServer(handler).listen(8080);
const securityHeaders = vercelConfig.routes.find(route => route.src === '/(.*)' && route.headers).headers;
const redirects = { '/products': '/work', '/capabilities': '/services', '/blog': '/journal' };

export default {
  async scheduled(controller, env, ctx) {
    if (controller.cron === '*/10 * * * *' && env.DEPLOYMENT_ENV === 'production') {
      ctx.waitUntil(invoiceReminders(database(), controller.scheduledTime)
        .catch(() => console.error('Private reminder job needs review.')));
      ctx.waitUntil(notifyOwner(database(), controller.scheduledTime,true)
        .catch(() => console.error('Private project alerts deferred until the next window.')));
      ctx.waitUntil(notifyOwner(database(), controller.scheduledTime)
        .catch(() => console.error('Owner activity email deferred until the next window.')));
    }
    if (controller.cron === '0 0 * * *') ctx.waitUntil(purgeWebsiteObservations(database()).catch(() => console.error('Website analytics retention job failed.')));
    ctx.waitUntil((async () => {
      const db = database();
      if (controller.cron === '0 0 * * *') await replenishConsultationSlots(db);
      await Promise.allSettled([retryPendingNotifications(db), reconcileCouponCheckouts(db), reconcileCallCheckouts(db), refreshCallCalendar(db), reconcileHourlyTimers(db).then(()=>assessSessions(db,env.AI))])
        .then(results => {
          if (results.some(result => result.status === "rejected")) console.warn("Scheduled commerce task requires review");
        });
    })());
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === 'www.capistortechnologies.com') {
      url.hostname = 'capistortechnologies.com';
      return Response.redirect(url.toString(), 308);
    }
    const route=url.pathname.replace(/^\/ar(?=\/|$)/,"")||"/";
    let response;
    if (url.pathname === '/api/project-media') {
      response = await projectMedia(request);
    } else if (url.pathname === '/api/brief') {
      response = await suggest(request, env.AI, env.APP_ORIGIN);
    } else if (url.pathname === '/api/commerce') {
      response = await handleAsNodeRequest(8080, request);
    } else if (url.pathname.startsWith('/api/')) {
      response = new Response('Not found', {status: 404});
    } else if (Object.hasOwn(redirects,route)) {
      response = new Response(null, {status: 308, headers: {Location: (route===url.pathname?"":"/ar")+redirects[route] + url.search}});
    } else if (!['GET', 'HEAD'].includes(request.method)) {
      response = new Response('Method not allowed', {status: 405, headers: {Allow: 'GET, HEAD'}});
    } else {
      response = await env.ASSETS.fetch(request);
      // Preserve browser routes, but do not return HTML for missing asset files.
      if (response.status === 404 && !url.pathname.split('/').pop().includes('.')) {
        const path=route.replace(/\/$/,"");
        const dynamic=/^\/(portal|admin)(\/|$)|^\/(login|staff|brief)$|^\/checkout\/[a-z0-9-]+$/.test(path);
        let valid=dynamic;
        // Support newly published catalogue and CMS entries between static builds.
        const match=path.match(/^\/(shop|services|blog)\/([a-z0-9-]{1,120})$/);
        if (match) {
          try{
            const [,section,slug]=match;
            const query=section==="blog" ? database().from("blog_posts").select("id").eq("is_published",true)
              : database().from("shop_items").select("id").eq("kind",section==="shop"?"digital":"service").eq("published",true);
            const {data,error}=await query.eq("slug",slug).maybeSingle();
            valid=!!data || !!error;
          }catch{valid=true}
        }
        url.pathname = '/app';
        response = await env.ASSETS.fetch(new Request(url, request));
        if (!valid) {
          response = new Response(response.body,{status:404,headers:response.headers});
          response.headers.set("X-Robots-Tag","noindex");
        }
      }
    }
    const result = new Response(response.body, response);
    if(url.pathname==='/api/commerce' && result.ok && result.headers.get("X-Capistor-Review")==="1"){
      result.headers.delete("X-Capistor-Review");
      ctx.waitUntil(assessSessions(database(),env.AI).catch(()=>console.warn("Session assessment deferred")));
    }
    for (const [key, value] of Object.entries(securityHeaders)) result.headers.set(key, value);
    if(route==='/print-cad-worker.js') result.headers.set('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
    if (/^\/(api|portal|admin|staff|login|checkout|brief|app)(\/|$)/.test(route)) {
      result.headers.set('Cache-Control', 'private, no-store');
      result.headers.set('X-Robots-Tag', 'noindex, nofollow');
    }
    if (process.env.DEPLOYMENT_ENV !== 'production' || url.hostname !== 'capistortechnologies.com') result.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return result;
  },
};
