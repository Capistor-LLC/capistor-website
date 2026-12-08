import {GetObjectCommand, PutObjectCommand} from "@aws-sdk/client-s3";
import {z} from "zod";
import {randomUUID} from "node:crypto";
import {outcomes, type CheckReport} from "../src/commerce/checklistModel.js";
import {check,env,storage} from "./runtime.js";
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
async function load(value:string) {
  try {
    const response=await storage().send(new GetObjectCommand({Bucket:env("R2_BUCKET"),Key:key(value)}));
    if(!response.Body||!response.ETag||(response.ContentLength??0)>65536) throw Error("Invalid checklist");
    const {rows,version,updatedAt}=reportSchema.parse(JSON.parse(await response.Body.transformToString()));
    return {report:{rows,version,updatedAt},etag:response.ETag};
  } catch(e){
    if(status(e)===404)return {report:blank,etag:null};
    throw new HttpError(503,"Delivery checks are temporarily unavailable.");
  }
}
// A private release keeps its UUID when the client claims the order.
// Only call this after unlocking the corresponding encrypted guide.
export async function guideReport(value:string) {
  try { return (await load(value)).report; }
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
  const current=await load(value);
  if(!save)return {...current.report,editable};
  const next=change.parse(body);
  const conflict=()=>new HttpError(409,"These checks have changed. Reload the latest version before editing.");
  if(current.report.version!==next.version)throw conflict();
  const report={rows:next.rows,version:randomUUID(),updatedAt:new Date().toISOString()};
  try{
    await storage().send(new PutObjectCommand({Bucket:env("R2_BUCKET"),Key:key(value),
      Body:JSON.stringify({...report,updatedBy:ctx.user.id}),ContentType:"application/json",CacheControl:"private, no-store",
      ...(current.etag?{IfMatch:current.etag}:{IfNoneMatch:"*"})}));
  }catch(e){
    if([409,412].includes(status(e)??0))throw conflict();
    throw new HttpError(503,"Could not save the checklist. Try again.");
  }
  return {...report,editable};
}
