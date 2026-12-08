import {GetObjectCommand} from "@aws-sdk/client-s3";
import {z} from "zod";
import {outcomes, type CheckReport, type CheckRevision} from "../src/commerce/checklistModel.js";
import {check,database,env,storage} from "./runtime.js";
import {allRows} from "./pagination.js";
import {HttpError,id} from "./policy.js";
import {canManageFiles} from "./access.js";
import {getOrder} from "./orders.js";
import type {Context} from "./auth.js";

const rows=z.array(z.object({
  label:z.string().trim().min(1).max(125), status:z.enum(outcomes),
}).strict()).max(60).refine(list=>new Set(list.map(r=>r.label.toLowerCase())).size===list.length,"Use different names for each check.");
export const reportSchema=z.object({
  rows, updatedAt:z.string().datetime(), version:id, updatedBy:id,
}).strict();
const target=z.object({id,source:z.enum(["order","release"])});
const change=target.extend({version:z.union([id,z.literal("")]),rows}).strict();
const key=(value:string)=>"delivery-checks/"+id.parse(value)+".json";
const blank:CheckReport={rows:[],version:"",updatedAt:""};
function status(e:unknown) {return (e as {$metadata?:{httpStatusCode?:number}})?.$metadata?.httpStatusCode;}
async function legacyReport(value:string) {
  try {
    const response=await storage().send(new GetObjectCommand({Bucket:env("R2_BUCKET"),Key:key(value)}));
    if(!response.Body||!response.ETag||(response.ContentLength??0)>65536) throw Error("Invalid checklist");
    return reportSchema.parse(JSON.parse(await response.Body.transformToString()));
  } catch(e){
    if(status(e)===404)return null;
    throw new HttpError(503,"Delivery checks are temporarily unavailable.");
  }
}
function revision(row:{rows:unknown;version:string;updated_at:string;revision:number}):CheckRevision {
  return {rows:rows.parse(row.rows),version:row.version,updatedAt:row.updated_at,revision:row.revision};
}
export async function checklistHistory(db:Context["db"],value:string):Promise<CheckRevision[]> {
  const saved=await allRows((from,to)=>db.from("delivery_check_revisions")
    .select("rows,version,updated_at,revision").eq("target_id",value)
    .order("revision",{ascending:false}).range(from,to));
  return saved.map(revision);
}
async function currentReport(db:Context["db"],value:string) {
  const latest=check(await db.from("delivery_check_revisions")
    .select("rows,version,updated_at,revision").eq("target_id",value)
    .order("revision",{ascending:false}).limit(1).maybeSingle());
  if(latest)return {report:revision(latest),legacy:null};
  const legacy=await legacyReport(value);
  return {report:legacy?{rows:legacy.rows,version:legacy.version,updatedAt:legacy.updatedAt}:blank,legacy};
}
// A private release keeps its UUID when the client claims the order.
// Only call this after unlocking the corresponding encrypted guide.
export async function guideReport(value:string) {
  try { return (await currentReport(database(),value)).report; }
  catch {console.warn("Delivery checklist unavailable");return undefined;}
}
export async function deliveryChecks(ctx:Context,body:unknown,save=false) {
  const {id:value,source}=target.parse(body);
  const editable=canManageFiles(ctx,true);
  if((save||source==="release")&&!editable)throw new HttpError(403,"Engineering staff access required.");
  if(source==="order")await getOrder(ctx,value);
  else {
    const item=check(await ctx.db.from("shop_items").select("id").eq("id",value)
      .eq("slug","private-release-"+value).eq("published",false).eq("kind","digital").maybeSingle());
    if(!item)throw new HttpError(404,"Private release unavailable.");
  }
  const current=await currentReport(ctx.db,value);
  if(!save)return {...current.report,editable,history:await checklistHistory(ctx.db,value)};
  const next=change.parse(body);
  const conflict=()=>new HttpError(409,"These checks have changed. Reload the latest version before editing.");
  if(current.report.version!==next.version)throw conflict();
  check(await ctx.db.rpc("publish_delivery_checks",{
    p_target:value,p_actor:ctx.user.id,p_version:next.version||null,p_rows:next.rows,p_legacy:current.legacy,
  }));
  const history=await checklistHistory(ctx.db,value);
  if(!history.length)throw new HttpError(503,"Could not load the published checklist. Reload the order.");
  return {...history[0],editable,history};
}
