import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import type { Context } from "./auth.js";
import { check, env, storage } from "./runtime.js";
import { HttpError, sha256 } from "./policy.js";

const key = "verification/trade-licence-2027.pdf";
export const validUntil = Date.parse("2027-11-14T00:00:00+04:00");
const secret = (user:string, nonce:string,expires:number) =>
  createHmac("sha256",env("SUPABASE_SERVICE_ROLE_KEY")).update(["licence",user,nonce,expires].join("|")).digest("hex");
export const proofValid = (nonce:string, counter:number) => sha256(nonce+"."+counter).startsWith("000");
const denied = () => new HttpError(403,"Verification expired. Please try again.");
export async function companyLicence(ctx:Context,input:unknown,challenge:boolean) {
  // In addition to verified sign-in and per-account limits, require a fresh single-use
  // browser challenge. This adds friction to scraping without sending data to a vendor.
  if(Date.now()>=validUntil)throw new HttpError(410,"The licence is awaiting renewal.");
  const user=ctx.user.id;
  if(challenge) {
    if(!check(await ctx.db.rpc("consume_api_limit",{p_key:"trade-request:"+user,p_limit:8,p_seconds:3600})))throw new HttpError(429,"Try again later.");
    const nonce=randomUUID(),expires=Date.now()+120000;
    return {nonce,expires,signature:secret(user,nonce,expires)};
  }
  const v=z.object({nonce:z.string().uuid(),expires:z.number().int(),signature:z.string().regex(/^[0-9a-f]{64}$/),counter:z.number().int().min(0).max(250000)}).strict().parse(input);
  if(v.expires<=Date.now()||!timingSafeEqual(Buffer.from(secret(user,v.nonce,v.expires)),Buffer.from(v.signature))||!proofValid(v.nonce,v.counter)) throw denied();
  if(!check(await ctx.db.rpc("consume_api_limit",{p_key:"trade-nonce:"+v.nonce,p_limit:1,p_seconds:180})))throw denied();
  if(!check(await ctx.db.rpc("consume_api_limit",{p_key:"trade-doc:"+user,p_limit:3,p_seconds:3600})))throw new HttpError(429,"Licence request limit reached.");
  const obj=await storage().send(new GetObjectCommand({Bucket:env("R2_BUCKET"),Key:key}));
  if(!obj.Body||!obj.ContentLength||obj.ContentLength>2000000)throw new HttpError(503,"Licence currently unavailable.");
  const pdf=Buffer.from(await obj.Body.transformToByteArray());
  if(!pdf.subarray(0,5).equals(Buffer.from("%PDF-")))throw new HttpError(503,"Licence currently unavailable.");
  return {document:pdf.toString("base64")};
}
