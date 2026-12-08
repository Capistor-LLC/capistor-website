import {z} from "zod";
import {check} from "./runtime.js";
import {HttpError,id} from "./policy.js";
import {staffRole,type Context} from "./auth.js";
import {getOrder} from "./orders.js";

type DB=Context["db"];
export const companionSignal=z.object({
 request_key:id,active:z.boolean(),category:z.enum(["design","research"]).optional(),billable:z.boolean(),
 note:z.string().trim().min(1).max(1000),session_id:id.optional(),idle_seconds:z.number().int().min(0).max(90).optional(),
 reason_code:z.enum(["design","research","idle","outside","social","unverified","unavailable","manual","end"]).optional()
}).strict().refine(v=>{
 if(!v.session_id && !v.reason_code)return v.idle_seconds===undefined;
 return !!v.session_id && !!v.reason_code && (v.active
   ? (v.reason_code==="design"||v.reason_code==="research") && v.category===v.reason_code
   : v.reason_code!=="design" && v.reason_code!=="research" && !v.category);
},"Activity signal does not match the tracking status");

export async function resolvePeriod(ctx:Context,input:unknown) {
 staffRole(ctx,["owner","admin","engineer"]);
 const b=z.object({order_id:id,period_id:id,accept:z.boolean(),note:z.string().trim().max(950).default("")}).strict().parse(input);
 await getOrder(ctx,b.order_id);
 if(b.accept&&b.note.length<3)throw new HttpError(400,"Describe the actual work.");
 check(await ctx.db.rpc("work_resolve",{p_actor:ctx.user.id,p_order:b.order_id,p_period:b.period_id,p_accept:b.accept,p_note:b.note}));
 return {ok:true};
}
export async function pendingPeriods(ctx:Context,order:string) {
 // Staff reviewing their own activity only. Never include these in client exports.
 staffRole(ctx,["owner","admin","engineer"]);
 const rows=check(await ctx.db.from("work_periods")
   .select("id,reason,started_at,ended_at,work_sessions!inner(actor_id,order_id,assessment,billable)")
   .eq("work_sessions.actor_id",ctx.user.id).eq("work_sessions.order_id",order)
   .eq("decision","pending").eq("final",true).order("started_at").limit(50));
 return rows.map(r=>{
   const parent=Array.isArray(r.work_sessions)?r.work_sessions[0]:r.work_sessions;
   return {id:r.id,reason:r.reason,started:r.started_at,ended:r.ended_at,billable:parent.billable,hint:parent.assessment};
 });
}
type Inference={run:(model:string,body:unknown)=>Promise<{response?:string;choices?:{message?:{content?:string}}[]}>};
type Signal={reason:string;started_at:string;ended_at:string;decision:string};
const codes=new Set(["portal","design","research","idle","outside","social","unavailable","unverified","manual"]);
export function activityContext(rows:Signal[]) {
 // Only bounded category labels and rounded durations reach inference. Never send text, IDs, dates or URLs.
 const focus=Math.max(0,rows.findIndex(r=>r.decision==="pending")-5);
 return rows.slice(focus,focus+15).filter(r=>codes.has(r.reason)).map(r=>[
   r.reason,Math.max(0,Math.min(480,Math.round((Date.parse(r.ended_at)-Date.parse(r.started_at))/60000)))
 ]);
}
export async function sessionHint(rows:Signal[],ai?:Inference){
 if(!rows.some(r=>r.decision==="pending"))return "clear";
 if(rows.some(r=>r.reason==="unavailable"&&r.decision==="pending"))return "signal_loss";
 if(!ai)return "unclear";
 try{
  const answer=await ai.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast",{
    messages:[{role:"system",content:"You are reviewing a time log. Input is [activity, minutes] in sequence. An unverified browser interval may be project research if it occurs between approved research or engineering intervals. Answer possible_research in that case, otherwise unclear. Never infer personal intent from idle time. Output a single label."},
    {role:"user",content:JSON.stringify(activityContext(rows))}],temperature:0,max_tokens:10});
  if((answer.response??answer.choices?.[0]?.message?.content)?.trim()==="possible_research")return "possible_research";
 }catch{/* A failed inference never adds a charge. */}
 return "unclear";
}
// Runs in the existing Worker schedule and after ending a session. A suggestion can never change the ledger.
export async function assessSessions(db:DB,ai?:Inference){
 const stale=new Date(Date.now()-120000).toISOString();
 const unclaimed="review_claimed_at.is.null,review_claimed_at.lt."+stale;
 const queue=check(await db.from("work_sessions").select("id").not("ended_at","is",null).is("reviewed_at",null).or(unclaimed).order("ended_at").limit(5));
 for(const row of queue){
   const claim=check(await db.from("work_sessions").update({review_claimed_at:new Date().toISOString()})
    .eq("id",row.id).is("reviewed_at",null).or(unclaimed).select("id").maybeSingle());
   if(!claim)continue;
   const rows=check(await db.from("work_periods").select("reason,started_at,ended_at,decision").eq("session_id",row.id).order("started_at").limit(501));
   const aiAllowed=rows.length<=500&&rows.some(r=>r.decision==="pending"&&r.reason==="unverified")&&
    check(await db.rpc("consume_api_limit",{p_key:"work-review:daily",p_limit:20,p_seconds:86400}));
   const hint=rows.length>500?"unclear":await sessionHint(rows,aiAllowed?ai:undefined);
   check(await db.from("work_sessions").update({assessment:hint,reviewed_at:new Date().toISOString()}).eq("id",row.id).is("reviewed_at",null));
 }
}
