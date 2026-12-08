import { afterEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { Context } from "../server/auth.js";
import * as runtime from "../server/runtime.js";
import { deliveryChecks, reportSchema } from "../server/delivery-checks.js";
import { addPCBChecks } from "../src/commerce/checklistModel.js";

const client=randomUUID(),id=randomUUID(),owner=randomUUID();
const rows=addPCBChecks([]);
const report={rows,updatedAt:new Date().toISOString(),version:randomUUID(),updatedBy:owner};
const release={source:"release",id,rows,version:report.version};
function actor(user=owner,role="engineer",aal="aal2"){
  let revisions:Record<string,unknown>[]=[];
  const target={select:()=>target,eq:()=>target,maybeSingle:async()=>({data:{client_id:client,id},error:null})};
  const history={select:()=>history,eq:()=>history,order:()=>history,limit:()=>history,
    maybeSingle:async()=>({data:revisions[0]??null,error:null}),range:async()=>({data:revisions,error:null})};
  const rpc=vi.fn(async (_name:string,b:Record<string,unknown>)=>{
    revisions=[{rows:b.p_rows,version:randomUUID(),updated_at:new Date().toISOString(),revision:2},
      {rows:report.rows,version:report.version,updated_at:report.updatedAt,revision:1}];
    return {data:revisions[0].version,error:null};
  });
  const db={from:(table:string)=>table==="delivery_check_revisions"?history:target,rpc};
  return {db,user:{id:user},role,aal,isAdmin:user===owner} as unknown as Context;
}
function storage(){
  const send=vi.fn().mockResolvedValue({Body:{transformToString:async()=>JSON.stringify(report)},ETag:'"old"'});
  vi.stubEnv("R2_BUCKET","test");
  vi.spyOn(runtime,"storage").mockReturnValue({send} as unknown as ReturnType<typeof runtime.storage>);
  return send;
}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs()});
it("appends pending PCB checks once, preserving custom and completed checks",()=>{
  expect(rows.length).toBe(10);
  expect(rows.every(r=>r.status==="pending")).toBe(true);
  const changed=addPCBChecks([{label:"Fit",status:"completed"},{...rows[0],status:"passed"}]);
  expect(changed.length).toBe(11);
  expect(addPCBChecks(changed)).toEqual(changed);
  expect(changed[1].status).toBe("passed");
  for(const bad of [[rows[0],rows[0]],[{label:" ",status:"passed"}],[{label:"X",status:"ok"}],Array(61).fill(rows[0])])
    expect(reportSchema.safeParse({...report,rows:bad}).success).toBe(false);
});
it("restricts the order report to its owner and hides the staff ID",async()=>{
  const send=storage(), body={source:"order",id};
  await expect(deliveryChecks(actor(randomUUID()),body)).rejects.toMatchObject({status:404});
  await expect(deliveryChecks(actor(client),release)).rejects.toMatchObject({status:403});
  for(const ctx of [actor(client),actor(owner,"sales"),actor(owner,"owner","aal1")])
    await expect(deliveryChecks(ctx,body,true)).rejects.toMatchObject({status:403});
  expect(send).not.toHaveBeenCalled();
  const visible=await deliveryChecks(actor(client),body);
  expect(visible).toMatchObject({rows,editable:false});
  expect(visible).not.toHaveProperty("updatedBy");
});
it("imports the previous private report and publishes through the transactional history API",async()=>{
  const send=storage(),ctx=actor();
  const saved=await deliveryChecks(ctx,release,true);
  expect(ctx.db.rpc).toHaveBeenCalledWith("publish_delivery_checks",{
    p_target:id,p_actor:owner,p_version:report.version,p_rows:rows,p_legacy:report,
  });
  expect(send).toHaveBeenCalledOnce();
  expect(saved.history).toHaveLength(2);
  expect(saved.history[1]).toEqual({...report,updatedBy:undefined,revision:1});
  expect(saved.history.every(r=>!("updatedBy" in r))).toBe(true);
  const loaded=await deliveryChecks(ctx,{id,source:"release"});
  expect(loaded.version).toBe(saved.version);
  expect(send).toHaveBeenCalledOnce();
  await expect(deliveryChecks(ctx,release,true)).rejects.toMatchObject({status:409});
});
it("creates the first revision without a legacy file and preserves removals",async()=>{
  const send=storage(),ctx=actor();
  send.mockRejectedValueOnce({$metadata:{httpStatusCode:404}});
  const saved=await deliveryChecks(ctx,{...release,version:"",rows:[]},true);
  expect(ctx.db.rpc).toHaveBeenCalledWith("publish_delivery_checks",expect.objectContaining({p_version:null,p_rows:[],p_legacy:null}));
  expect(saved.rows).toEqual([]);
});
