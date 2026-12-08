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
  const db={from:()=>db,select:()=>db,eq:()=>db,maybeSingle:async()=>({data:{client_id:client,id},error:null})};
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
it("uses conditional writes for initial publication and subsequent changes",async()=>{
  const send=storage();
  send.mockRejectedValueOnce({$metadata:{httpStatusCode:404}});
  await deliveryChecks(actor(),{...release,version:""},true);
  expect(send.mock.calls[1][0].input).toMatchObject({IfNoneMatch:"*",Key:"delivery-checks/"+id+".json"});
  await deliveryChecks(actor(),release,true);
  expect(send.mock.calls[3][0].input.IfMatch).toBe('"old"');
  expect(JSON.parse(send.mock.calls[3][0].input.Body).updatedBy).toBe(owner);
  await expect(deliveryChecks(actor(),{...release,version:""},true)).rejects.toMatchObject({status:409});
  expect(send).toHaveBeenCalledTimes(5);
  send.mockResolvedValueOnce({Body:{transformToString:async()=>JSON.stringify(report)},ETag:'"old"'})
    .mockRejectedValueOnce({$metadata:{httpStatusCode:412}});
  await expect(deliveryChecks(actor(),release,true)).rejects.toMatchObject({status:409});
});
