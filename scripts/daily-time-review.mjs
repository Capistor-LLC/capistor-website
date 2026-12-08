#!/usr/bin/env node
// Read-only report for Shoaib's private Codex schedule. Only category evidence and ledger values.
import {createClient} from "@supabase/supabase-js";
import {pathToFileURL} from "node:url";

export function reviewWindow(now=new Date()){
 // 21:00 Dubai is 17:00 UTC year-round. Half-open boundaries avoid duplicates.
 let end=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate(),17);
 if(end>now.getTime())end-=86400000;
 return {start:new Date(end-86400000).toISOString(),end:new Date(end).toISOString()};
}
const local=iso=>new Date(Date.parse(iso)+14400000).toISOString().slice(0,19).replace("T"," ");
export function summarize({window,periods,ledger,blocks}){
 const reports=new Map(),byId=new Map(blocks.map(b=>[b.order_id,b]));
 function project(key){
  if(!reports.has(key)){
   const block=byId.get(key);
   if(!block||!/^CAP-[A-Z\d-]{6,40}$/.test(block.client_orders.reference))throw Error("Missing project reference");
   reports.set(key,{reference:block.client_orders.reference,open:"https://capistortechnologies.com/portal/orders/"+key+"?tab=hours",
    remainingSeconds:Math.max(0,(block.authorized_minutes||0)*60-block.used_seconds),design:0,portal:0,research:0,manual:0,credits:0,nonbillable:0,netBillable:0,
    excluded:{},pendingSeconds:0,previousPendingSeconds:0,questions:[],timeline:[],sessions:new Set()});
  }
  return reports.get(key);
 }
 for(const e of ledger){
  const r=project(e.order_id);
  if(!e.billable){r.nonbillable+=e.seconds;continue}
  const field=e.kind==="credit"?"credits":e.kind==="manual"?"manual":e.source.endsWith(":research")?"research":e.source.startsWith("browser:")?"portal":"design";
  r[field]+=e.seconds;r.netBillable+=e.seconds;
 }
 for(const p of periods){
  const s=p.work_sessions;
  const a=Date.parse(p.started_at),b=Date.parse(p.ended_at),start=Date.parse(window.start),end=Date.parse(window.end);
  const from=Math.max(a,start),to=Math.min(b,end);
  const ask=p.final&&p.decision==="pending"&&b<=end;
  if(to<=from&&!ask)continue;
  const r=project(s.order_id);
  if(to>from){
   const seconds=Math.floor((to-from)/1000);
   r.sessions.add(p.session_id);
   if(p.decision==="excluded"||p.decision==="dismissed")r.excluded[p.reason]=(r.excluded[p.reason]||0)+seconds;
   const segment={from:local(new Date(from).toISOString()),to:local(new Date(to).toISOString()),seconds,reason:p.reason,decision:p.decision,source:s.source};
   if(p.decision==="pending")r.pendingSeconds+=seconds;
   if(p.decision==="accepted")segment.recordedAs="manual";
   r.timeline.push(segment);
  }
  if(ask){
   const previous=Math.max(0,Math.floor((Math.min(start,b)-a)/1000));
   r.previousPendingSeconds+=previous;
   r.questions.push({from:local(p.started_at),to:local(p.ended_at),seconds:Math.floor((b-a)/1000),priorSeconds:previous,reason:p.reason,hint:s.assessment,canBill:s.billable});
  }
 }
 return {timeZone:"Asia/Dubai",from:local(window.start),until:local(window.end),unit:"seconds",accounting:"Ledger postings by recorded time. Timeline is evidence only. Accepted periods already appear as manual entries. Never add the timeline to the ledger.",projects:[...reports.values()].map(r=>({...r,sessions:r.sessions.size}))};
}
async function read(query){
 const {data,error}=await query;if(error)throw Error("Unable to read the private time report. Check connectivity and schema access ("+(error.code||"unknown")+").");return data;
}
async function pages(make){
 const result=[];for(let offset=0;offset<50000;offset+=500){
  const rows=await read(make().range(offset,offset+499));result.push(...rows);if(rows.length<500)return result;
 }throw Error("Time report exceeded the page limit. No partial totals returned.");
}
export async function dailyReport(){
 if(new URL(process.env.SUPABASE_URL).hostname!=="mqzxzvesyjfftddquxik.supabase.co")throw Error("Wrong project");
 const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {user_id:owner}=await read(db.from("staff_members").select("user_id").eq("active",true).eq("role","owner").single());
 const window=reviewWindow();
 const [periods,ledger]=await Promise.all([
 pages(()=>db.from("work_periods").select("id,session_id,started_at,ended_at,decision,final,reason,work_sessions!inner(actor_id,order_id,assessment,billable,source)").eq("work_sessions.actor_id",owner)
 .lt("started_at",window.end).or("ended_at.gt."+window.start+",decision.eq.pending").order("started_at").order("id")),
 pages(()=>db.from("hourly_time_entries").select("id,order_id,kind,billable,seconds,source").eq("actor_id",owner)
 .gte("created_at",window.start).lt("created_at",window.end).order("created_at").order("id"))
 ]);
 const ids=[...new Set([...periods.map(p=>p.work_sessions.order_id),...ledger.map(e=>e.order_id)])];
 const blocks=[];for(let i=0;i<ids.length;i+=75)blocks.push(...await read(db.from("hourly_blocks").select("order_id,authorized_minutes,used_seconds,client_orders!inner(reference)").in("order_id",ids.slice(i,i+75))));
 return summarize({window,periods,ledger,blocks});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await dailyReport()))}catch(e){console.error(e.message);process.exitCode=1}
}
