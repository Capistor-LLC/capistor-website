import {z} from "zod";
import {check} from "./runtime.js";
import {type Context,staffRole} from "./auth.js";
import {canManageFiles} from "./access.js";
import {getOrder} from "./orders.js";
import {projectOrder} from "./checkpoints.js";
import {id,text,HttpError} from "./policy.js";
import {stages,routes} from "../src/commerce/partsModel.js";

const row=z.object({id,name:text(145),qty:text(35),group:z.enum(routes),state:z.enum(stages),eta:z.union([z.iso.date(),z.literal("")])}).strict();
export const partsSchema=z.object({summary:text(2400),note:z.string().trim().max(2400),route:z.enum(["review","ready","build"]),
  rows:z.array(row).min(1).max(120).refine(rows=>new Set(rows.map(r=>r.id)).size===rows.length)}).strict();
const payload=z.discriminatedUnion("action",[
  z.object({action:z.literal("read")}),z.object({action:z.literal("scene")}),
  z.object({action:z.literal("save"),revision:id.nullable(),data:partsSchema}),
  z.object({action:z.literal("publish"),revision:id,confirm:z.literal(true)}),
  z.object({action:z.literal("respond"),revision:id,approved:z.boolean(),comment:z.string().trim().max(2000)}),
]);
export async function projectParts(ctx:Context,body:unknown){
  const {order_id}=z.object({order_id:id}).parse(body);
  const b=payload.parse(body);
  const order=await getOrder(ctx,order_id);
  if(!projectOrder(order))throw new HttpError(404,"Project plan unavailable");
  const staff=canManageFiles(ctx,true);
  if(b.action!=="read"&&b.action!=="scene"){
    if(b.action==="respond"){
      if(order.client_id!==ctx.user.id)throw new HttpError(403,"Client access required");
      if(!b.approved&&!b.comment)throw new HttpError(400,"Please describe the requested change.");
    }else staffRole(ctx,["owner","admin","engineer"]);
    check(await ctx.db.rpc("update_project_parts",{p_order:order_id,p_actor:ctx.user.id,p_revision:b.revision,p_action:b.action,
      p_data:b.action==="save"?b.data:b.action==="respond"?{approved:b.approved,comment:b.comment}:{}}));
    return {ok:true};
  }
  const meta=check(await ctx.db.from("project_parts").select("published_revision").eq("order_id",order_id).maybeSingle());
  if(!staff&&!meta?.published_revision)throw new HttpError(404,"Project plan unavailable");
  if(b.action==="scene"){
    const data=check(await ctx.db.from("project_parts").select("scene").eq("order_id",order_id).single());
    if(!data.scene)throw new HttpError(404,"No model for this project");
    return data.scene;
  }
  const pub=meta?.published_revision||null;
  const response=pub?check(await ctx.db.from("project_parts_responses").select("approved,comment,created_at").eq("order_id",order_id).eq("revision",pub).maybeSingle()):null;
  const shared={published:pub,response,readOnly:order.status==="completed",hasScene:!!meta&&!!check(await ctx.db.from("project_parts")
    .select("order_id").eq("order_id",order_id).not("scene","is",null).maybeSingle())};
  if(staff){
    const work=meta?check(await ctx.db.from("project_parts").select("revision,working").eq("order_id",order_id).single()):null;
    return {...shared,editable:true,revision:work?.revision||null,plan:work?.working||{summary:"",note:"",route:"review",rows:[]}};
  }
  const release=check(await ctx.db.from("project_parts_releases").select("data").eq("order_id",order_id).eq("revision",pub).single());
  return {...shared,editable:false,revision:pub,plan:release.data};
}
