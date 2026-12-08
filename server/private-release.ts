import { createHmac, timingSafeEqual } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";
import type { Guide } from "../src/commerce/guideSchema.js";
import type { Context } from "./auth.js";
import { check, env, storage } from "./runtime.js";
import { HttpError, id, sha256 } from "./policy.js";
import { createOrder } from "./orders.js";
import {allRows} from "./pagination.js";

const lifetime = 1800;
const unavailable = () => new HttpError(403,"Reopen your private link and enter the guide password to continue.");
const cookieName = (value:string) => "__Host-release-"+value;
const schema = z.object({item:id, revision:z.number().int(), cents:z.number().int(), digest:z.string().regex(/^[a-f0-9]{64}$/), until:z.number().int()});
export type Release = z.infer<typeof schema>;
function mac(body:string) {
  return createHmac("sha256",env("R2_SECRET_ACCESS_KEY")).update("capistor:checkout:v1:"+body).digest("hex");
}
export function issueRelease(r:Omit<Release,"until">) {
  const body=Buffer.from(JSON.stringify({...r,until:Date.now()+lifetime*1000})).toString("base64url");
  return [cookieName(r.item)+"="+body+"."+mac(body),"Secure","HttpOnly","SameSite=Lax","Path=/","Max-Age="+lifetime].join("; ");
}
export function readRelease(header:string|undefined, item:string) {
  const name=cookieName(id.parse(item))+"=";
  const value=header?.split(";").map(v=>v.trim()).find(v=>v.startsWith(name))?.slice(name.length);
  if(!value||!/^[-_a-zA-Z0-9]{1,600}\.[a-f0-9]{64}$/.test(value)) throw unavailable();
  const [body,sig]=value.split(".");
  if(!timingSafeEqual(Buffer.from(sig),Buffer.from(mac(body)))) throw unavailable();
  const r=schema.parse(JSON.parse(Buffer.from(body,"base64url").toString()));
  if(r.item!==item||r.until<=Date.now())throw unavailable();
  return r;
}
export async function prepareRelease(guide:Guide) {
  const r=guide.release;
  if(!r||guide.channel!=="direct")throw unavailable();
  const client=storage();
  const sign=(name:string, step=false)=>getSignedUrl(client,new GetObjectCommand({
    Bucket:env("R2_BUCKET"),Key:"private-previews/"+r.item+"/"+name,
    ...(step?{ResponseContentDisposition:'attachment; filename="assembly-R'+guide.revision+'.step"'}:{}),
    ResponseCacheControl:"private, no-store",
  }),{expiresIn:lifetime});
  const [model,step]=await Promise.all([sign("preview.gz"),sign("assembly.step",true)]);
  return {cookie:issueRelease({...r,revision:guide.revision,cents:guide.priceUsd*100}),model,step};
}
export function digestFiles(files:{id:string;sha256:string}[]) {
  return sha256(files.map(f=>f.id+":"+f.sha256).sort().join("|"));
}
export async function releaseCheckout(ctx:Context, header:string|undefined, body:unknown, submit:boolean) {
  const {item}=z.object({item:id}).parse(body);
  const ticket=readRelease(header,item);
  const order=check(await ctx.db.from("client_orders").select("id,item_id,client_id").eq("id",item).maybeSingle());
  if(order) {
    if(order.client_id!==ctx.user.id||order.item_id!==item)throw new HttpError(409,"This project is already linked to another account.");
    return {order:order.id};
  }
  const row=check(await ctx.db.from("shop_items").select("*").eq("id",item).eq("published",false).maybeSingle());
  if(!row||row.slug!=="private-release-"+item||row.price_minor!==ticket.cents||row.version!==String(ticket.revision)||row.kind!=="digital"||row.currency!=="USD"||row.tax_bps||row.requires_quote||!row.license_text) throw unavailable();
  const files=await allRows((from,to)=>ctx.db.from("project_files").select("id,sha256,filename")
    .eq("item_id",item).eq("status","approved").order("filename").order("id").range(from,to));
  if(!files.length||digestFiles(files)!==ticket.digest)throw new HttpError(409,"The file set has changed. Please request an updated guide.");
  const settings=check(await ctx.db.from("business_settings").select("stripe_enabled,terms,privacy,refund_policy").eq("id",true).single());
  if(!settings.stripe_enabled)throw new HttpError(409,"Stripe checkout is temporarily unavailable.");
  const version=sha256(JSON.stringify([row.title,row.scope,row.license_text,settings.terms,settings.privacy,settings.refund_policy]));
  if(!submit)return {title:row.title,amount:ticket.cents,license:row.license_text,files:files.map(f=>f.filename),version};
  const b=z.object({confirmed:z.literal(true),version:z.literal(version),name:z.string(),phone:z.string(),address:z.string(),company:z.string()}).strict().extend({item:id}).parse(body);
  const result=await createOrder(ctx,{
    item_id:item,request_key:item,client_name:b.name,phone_e164:b.phone,company:b.company,billing_address:b.address,
    brief:"Client confirmed "+row.title+" and accepted the listed delivery files before checkout.",
    marketing_phone_consent:false,accept_terms:true,accept_license:true,
  },{ticket,version});
  if(result.id!==item)throw unavailable();
  return {order:result.id};
}
