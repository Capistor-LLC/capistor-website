import {z} from "zod";
import {check} from "./runtime.js";
import type {Context} from "./auth.js";
import {getOrder,createOrder} from "./orders.js";
import {id,text,HttpError} from "./policy.js";
import {changeTypes,supportsVersions,type RevisionLink} from "../src/commerce/versionModel.js";
import {allRows} from "./pagination.js";
import type {Order} from "../src/commerce/types.js";

export async function projectVersions(ctx:Context,order:Order) {
  if (!supportsVersions(order)&&!order.parent_project_id)return [];
  const root=order.parent_project_id||order.id;
  const rows=await allRows((from,to)=>ctx.db.from("client_orders")
    .select("id,reference,status,payment_status,created_at,revision:item_snapshot->project_revision")
    .eq("parent_project_id",root).eq("client_id",order.client_id).order("created_at",{ascending:false}).order("id").range(from,to));
  return rows;
}

export async function requestVersion(ctx:Context,body:unknown){
  const input=z.object({order_id:id,request_key:id,kind:z.enum(changeTypes),base:text(50),target:text(70).regex(/^[^\r\n]+$/),
    note:text(5000),accept_terms:z.literal(true),phone_e164:z.string(),billing_address:text(2000)}).strict().parse(body);
  if(input.kind==="issue")throw new HttpError(400,"Report a problem in the project conversation. No new estimate is required.");
  const source=await getOrder(ctx,input.order_id);
  if(ctx.user.id!==source.client_id||!supportsVersions(source))throw new HttpError(403,"Select your paid source project.");
  const parent=source.parent_project_id?await getOrder(ctx,source.parent_project_id):source;
  if(parent.client_id!==ctx.user.id||!supportsVersions(parent))throw new HttpError(409,"The original project is unavailable.");
  const item=check(await ctx.db.from("shop_items").select("id").eq("slug","hourly-engineering").eq("published",true).single());
  const rev:RevisionLink={source_id:source.id,parent_id:parent.id,parent_reference:parent.reference,base:input.base,target:input.target,kind:input.kind};
  const note={hole:"Hole size",silkscreen:"Silkscreen",amend:"Amendment",issue:"Issue review",variant:"PCB variant",next:"New version"}[input.kind];
  const saved=await createOrder(ctx,{item_id:item.id,request_key:input.request_key,client_name:source.client_name,
    company:source.company||"",billing_address:input.billing_address,brief:parent.reference+" · "+note+" · "+input.base+" → "+input.target+"\n"+input.note,
    phone_e164:input.phone_e164,marketing_phone_consent:false,accept_terms:true,accept_license:false},undefined,rev);
  const result=await getOrder(ctx,saved.id);
  if(result.parent_project_id!==parent.id||result.item_snapshot.project_revision?.source_id!==source.id)
    throw new HttpError(409,"This submission was already used. Reopen the project to check its history.");
  return {id:saved.id,parent_id:parent.id};
}
