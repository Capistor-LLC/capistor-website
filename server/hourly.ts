import {companionSignal,pendingPeriods} from "./session-review.js";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Context } from "./auth.js";
import { staffRole } from "./auth.js";
import { canManageFiles } from "./access.js";
import { check, database } from "./runtime.js";
import { getOrder } from "./orders.js";
import { allRows } from "./pagination.js";
import { HttpError, id, renderTemplate, sha256, text } from "./policy.js";
import { money } from "../src/commerce/types.js";

export const HOURLY_SLUG="hourly-engineering";
export const hourlyOrder=(order:{item_snapshot:{slug?:string;hourly_policy_version?:string}})=>
  order.item_snapshot.slug===HOURLY_SLUG && order.item_snapshot.hourly_policy_version==="1";
const target=z.object({order_id:id});
const minutes=z.number().int().min(15).max(4800).refine(n=>n%15===0,"Choose quarter-hour increments.");
export const estimateSchema=target.extend({revision:id,min_minutes:minutes,max_minutes:minutes,
  rate_minor:z.number().int().min(100).max(1000000).default(6000),scope:text(),exclusions:text()})
  .refine(v=>v.min_minutes<=v.max_minutes,"Minimum hours must not exceed maximum hours.");
const reviewFields={session_id:id.optional(),idle_seconds:z.number().int().min(0).max(90).optional()};
const activity=z.object({...reviewFields,source:z.enum(["browser","companion"]).default("browser"),category:z.enum(["design","research"]),billable:z.boolean(),note:text(1000)});
export const hourlyActionSchema=target.extend({request_key:id,change:z.discriminatedUnion("action",[
  activity.extend({action:z.literal("start")}),activity.extend({action:z.literal("heartbeat")}),
  z.object({action:z.literal("pause"),...reviewFields,billable:z.boolean().optional(),reason_code:z.enum(["idle","outside","end","manual"]).optional()}),z.object({action:z.literal("revoke_companion")}),
  z.object({action:z.literal("manual"),seconds:z.number().int().positive().max(28800),started_at:z.string().datetime(),billable:z.boolean(),note:text(1000)}),
  z.object({action:z.literal("update"),findings:z.string().trim().max(4000),files:z.array(id).max(20)}),
  z.object({action:z.literal("credit"),entry_id:id,note:text(1000)}),
  z.object({action:z.literal("close"),note:text(2000)}),
])});

export async function hourlyView(ctx:Context,body:unknown){
  const {order_id}=target.parse(body);
  const order=await getOrder(ctx,order_id);
  if(!hourlyOrder(order))throw new HttpError(404,"Hourly work is unavailable for this order.");
  const detailed=ctx.user.id===order.client_id||canManageFiles(ctx,true);
  const [block,timer,entries,summaries]=await Promise.all([
    ctx.db.from("hourly_blocks").select("*").eq("order_id",order_id).single(),
    detailed?ctx.db.from("hourly_timers").select("actor_id,state,source,category,billable,note,accounted_at,lease_until").eq("order_id",order_id).maybeSingle():Promise.resolve({data:null,error:null}),
    detailed?allRows((from,to)=>ctx.db.from("hourly_time_entries").select("id,actor_id,kind,seconds,billable,started_at,ended_at,note,source,reverses_id,created_at")
      .eq("order_id",order_id).order("created_at").order("id").range(from,to)):Promise.resolve([]),
    ctx.db.from("hourly_thresholds").select("threshold,created_at,notification_id").eq("order_id",order_id).order("threshold"),
  ]);
  const files=check(await ctx.db.from("project_files").select("id,filename,version_label,sha256")
    .eq("order_id",order_id).eq("status","approved").neq("uploaded_by",order.client_id).order("created_at").limit(200));
  const value=check(block),running=check(timer);
  const review=ctx.isAdmin&&["owner","admin","engineer"].includes(ctx.role||"")&&order.client_id!==ctx.user.id
    ?await pendingPeriods(ctx,order_id):undefined;
  return {block:value,timer:running,entries,summaries:check(summaries),files,...(review?{review}:{}),
    order:{id:order.id,reference:order.reference,status:order.status,payment_status:order.payment_status,
      scope:order.item_snapshot.scope,exclusions:order.item_snapshot.exclusions},
    editable:canManageFiles(ctx,true),isClient:ctx.user.id===order.client_id,
    canReconcile:ctx.isAdmin && ["owner","admin"].includes(ctx.role||""),
    actor:ctx.user.id,serverNow:new Date().toISOString()};
}
export async function hourlyPaymentReady(ctx:Context,order:{id:string;total_minor:number;item_snapshot:{slug?:string;hourly_policy_version?:string}}){
  if(order.item_snapshot.slug!==HOURLY_SLUG)return;
  const block=check(await ctx.db.from("hourly_blocks").select("state,authorized_at,authorized_total_minor")
    .eq("order_id",order.id).single());
  if(!hourlyOrder(order)||block.state!=="authorized"||!block.authorized_at||block.authorized_total_minor!==order.total_minor)
    throw new HttpError(409,"Choose and authorize the engineering hours before paying.");
}
export async function hourlyEstimate(ctx:Context,body:unknown){
  staffRole(ctx,["owner","admin","engineer"]);
  const b=estimateSchema.parse(body);await getOrder(ctx,b.order_id);
  check(await ctx.db.rpc("hourly_estimate",{p_order:b.order_id,p_actor:ctx.user.id,p_revision:b.revision,
    p_min:b.min_minutes,p_max:b.max_minutes,p_rate:b.rate_minor,p_scope:b.scope,p_exclusions:b.exclusions}));
  return {ok:true};
}
export async function hourlyAuthorize(ctx:Context,body:unknown){
  const b=target.extend({revision:id,minutes,consent:z.literal(true)}).parse(body);
  const order=await getOrder(ctx,b.order_id);
  if(order.client_id!==ctx.user.id)throw new HttpError(403,"Only the client may authorize paid hours.");
  const block=check(await ctx.db.from("hourly_blocks").select("rate_minor,estimate_min_minutes,estimate_max_minutes")
    .eq("order_id",order.id).single());
  const [settings,template]=await Promise.all([
    ctx.db.from("business_settings").select("legal_name,address,contact_email").eq("id",true).single(),
    ctx.db.from("legal_templates").select("title,body").eq("id","contract").eq("approved",true).single(),
  ]);
  const company=check(settings),contract=check(template),total=Math.round(b.minutes*block.rate_minor/60);
  const hourlyTerms=`\n\nAUTHORIZED ENGINEERING TIME\nEstimated range: ${block.estimate_min_minutes/60}–${block.estimate_max_minutes/60} hours. Authorized block: ${b.minutes/60} hours. Hourly rate: ${money(block.rate_minor,"USD")}. Maximum prepaid charge: ${money(total,"USD")}.\nOnly recorded active or explicitly entered work consumes this block. Idle, paused and nonbillable periods do not consume authorized paid time. The timer stops at the authorized cap. Extra work needs a separate scope and client authorization. Unused prepaid time is shown in the ledger and reconciled under the agreed cancellation/refund terms. Activity detection is an optional local staff tool and does not prove engineering quality or completion.`;
  const content=renderTemplate(contract.body,{
    company_name:company.legal_name,company_address:company.address,client_name:order.client_name,
    client_company:order.company||"Individual",client_address:order.billing_address,client_email:ctx.user.email||"Verified account",
    effective_date:new Date().toISOString().slice(0,10),support_email:company.contact_email,reference:order.reference,
    project_title:order.item_snapshot.title,scope:order.item_snapshot.scope,exclusions:order.item_snapshot.exclusions,
    total:money(total,"USD"),delivery_days:String(order.item_snapshot.delivery_days),revisions:String(order.item_snapshot.revision_limit),brief:order.brief,
  })+hourlyTerms;
  check(await ctx.db.rpc("hourly_authorize",{p_order:order.id,p_client:ctx.user.id,p_revision:b.revision,p_minutes:b.minutes,
    p_title:contract.title,p_contract:content,p_hash:sha256(content)}));
  return {ok:true};
}
export async function hourlyTime(ctx:Context,body:unknown){
  staffRole(ctx,["owner","admin","engineer"]);
  const b=hourlyActionSchema.parse(body);await getOrder(ctx,b.order_id);
  if((b.change.action==="start"||b.change.action==="heartbeat")&&b.change.source==="companion")
    throw new HttpError(400,"Use a paired companion for native activity tracking.");
  if("session_id" in b.change && b.change.session_id){
    check(await ctx.db.rpc("work_tick",{p_order:b.order_id,p_actor:ctx.user.id,p_request:b.request_key,p_session:b.change.session_id,
      p_reason:b.change.action==="pause"?(b.change.reason_code||"end"):"portal",p_data:{...b.change,source:"browser"}}));
  }else check(await ctx.db.rpc("hourly_action",{p_order:b.order_id,p_actor:ctx.user.id,p_request:b.request_key,p_action:b.change.action,p_data:b.change}));
  const state=check(await ctx.db.from("hourly_blocks").select("used_seconds,authorized_minutes").eq("order_id",b.order_id).single());
  return {ok:true,capped:state.used_seconds>=state.authorized_minutes*60};
}
export async function hourlyCompanionPair(ctx:Context,body:unknown){
  staffRole(ctx,["owner","admin","engineer"]);
  const {order_id}=target.extend({consent:z.literal(true)}).parse(body);
  const order=await getOrder(ctx,order_id);
  if(!hourlyOrder(order)||order.payment_status!=="paid"||!["in_progress","client_review"].includes(order.status))
    throw new HttpError(409,"Pair the companion only with a paid active hourly order.");
  const token=randomBytes(32).toString("base64url"),expiresAt=new Date(Date.now()+8*3600000).toISOString();
  check(await ctx.db.from("hourly_companion_tokens").insert({token_hash:sha256(token),actor_id:ctx.user.id,order_id,expires_at:expiresAt}));
  return {token,expiresAt,orderId:order_id};
}
export async function hourlyCompanionHeartbeat(authorization:string|undefined,body:unknown){
  const token=authorization?.match(/^Hourly ([A-Za-z0-9_-]{43})$/)?.[1];
  if(!token)throw new HttpError(401,"A scoped companion pairing is required.");
  const db=database();
  const paired=check(await db.from("hourly_companion_tokens").select("order_id,actor_id,expires_at")
    .eq("token_hash",sha256(token)).is("revoked_at",null).gt("expires_at",new Date().toISOString()).maybeSingle());
  if(!paired)throw new HttpError(401,"Companion pairing expired or was revoked.");
  const b=companionSignal.parse(body);
  const allowed=check(await db.rpc("consume_api_limit",{p_key:"hourly-companion:"+sha256(token),p_limit:30,p_seconds:60}));
  if(!allowed)throw new HttpError(429,"Companion activity checks are too frequent.");
  if(b.session_id){
    check(await db.rpc("work_tick",{p_order:paired.order_id,p_actor:paired.actor_id,p_request:b.request_key,p_session:b.session_id,
      p_reason:b.reason_code,p_data:{source:"companion",token_hash:sha256(token),idle_seconds:b.idle_seconds,billable:b.billable,note:b.note}}));
  }else check(await db.rpc("hourly_action",{p_order:paired.order_id,p_actor:paired.actor_id,p_request:b.request_key,
    p_action:b.active?"start":"pause",p_data:{source:"companion",token_hash:sha256(token),category:b.category||"design",billable:b.billable,note:b.note}}));
  const block=check(await db.from("hourly_blocks").select("used_seconds,authorized_minutes").eq("order_id",paired.order_id).single());
  return {ok:true,capped:b.billable&&block.used_seconds>=block.authorized_minutes*60};
}
export async function reconcileHourlyTimers(db:Context["db"]){
  const rows=check(await db.from("hourly_timers").select("order_id").eq("state","running")
    .lte("lease_until",new Date().toISOString()).order("lease_until").limit(100));
  for(const timer of rows)check(await db.rpc("hourly_reconcile",{p_order:timer.order_id}));
  check(await db.rpc("work_sweep"));
}
