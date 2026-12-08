import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { Context } from "../server/auth.js";
import { downloadFile,reviewFile } from "../server/files.js";

const mocks=vi.hoisted(()=>({sign:vi.fn(),getOrder:vi.fn(),event:vi.fn()}));
vi.mock("@aws-sdk/s3-request-presigner",()=>({getSignedUrl:mocks.sign}));
vi.mock("../server/runtime.js",async importOriginal=>({
  ...await importOriginal<typeof import("../server/runtime.js")>(),env:()=>"fictional-bucket",storage:()=>({}),
}));
vi.mock("../server/orders.js",()=>({getOrder:mocks.getOrder,event:mocks.event,agreementsReady:vi.fn()}));
const buyer=randomUUID(),staff=randomUUID(),fileId=randomUUID();
const file={id:fileId,item_id:randomUUID(),order_id:null,uploaded_by:staff,status:"approved",filename:"board-R2.zip",object_key:"private/fictional"};
function context(value:Omit<typeof file,"order_id">&{order_id:string|null}=file,entitled=true){
  const ids=Array.from({length:501},()=>randomUUID());
  const ranges=vi.fn(async (from:number,to:number)=>({data:ids.slice(from,to+1).map(order_id=>({order_id})),error:null}));
  let batch:string[]=[];
  const query={select:()=>query,eq:()=>query,order:()=>query,
    in:(_column:string,values:string[])=>{batch=values;return query},
    limit:async()=>({data:entitled&&batch.includes(ids[500])?[{id:ids[500]}]:[],error:null}),
    range:ranges,maybeSingle:async()=>({data:value,error:null})};
  const rpc=vi.fn().mockResolvedValue({data:true,error:null});
  return {ctx:{db:{from:()=>query,rpc},user:{id:buyer},isAdmin:false,role:null,aal:"aal1"} as unknown as Context,ranges,rpc};
}
beforeEach(()=>{vi.clearAllMocks();mocks.sign.mockResolvedValue("https://example.test/temporary")});
afterEach(()=>vi.restoreAllMocks());
it("finds a paid entitlement beyond the first page and signs a short-lived uncached download",async()=>{
  const {ctx,ranges}=context();
  expect(await downloadFile(ctx,fileId)).toEqual({url:"https://example.test/temporary"});
  expect(ranges.mock.calls).toEqual([[0,499],[500,999]]);
  expect(mocks.sign).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({input:expect.objectContaining({
    Key:file.object_key,ResponseCacheControl:"private, no-store",ResponseContentType:"application/octet-stream",
  })}),{expiresIn:60});
});
it("refuses product files without a currently paid entitlement or while quarantined",async()=>{
  await expect(downloadFile(context(file,false).ctx,fileId)).rejects.toMatchObject({status:404});
  await expect(downloadFile(context({...file,status:"quarantined"}).ctx,fileId)).rejects.toMatchObject({status:409});
  expect(mocks.sign).not.toHaveBeenCalled();
});
it("requires the client owner and payment for company project deliverables",async()=>{
  const value={...file,order_id:randomUUID()};
  mocks.getOrder.mockResolvedValue({client_id:buyer,payment_status:"refunded"});
  await expect(downloadFile(context(value).ctx,fileId)).rejects.toMatchObject({status:403});
  mocks.getOrder.mockResolvedValue({client_id:staff,payment_status:"paid"});
  const ctx={...context(value).ctx,isAdmin:true,role:"support",aal:"aal2"};
  await expect(downloadFile(ctx,fileId)).rejects.toMatchObject({status:403});
  expect(mocks.sign).not.toHaveBeenCalled();
});
it("allows quarantine review only to engineering staff with MFA",async()=>{
  const {ctx}=context({...file,status:"quarantined"});
  await expect(downloadFile({...ctx,isAdmin:true,role:"engineer",aal:"aal1"},fileId,true)).rejects.toMatchObject({status:409});
  await expect(downloadFile({...ctx,isAdmin:true,role:"engineer",aal:"aal2"},fileId,true)).resolves.toHaveProperty("url");
});
it("requires explicit scan confirmation and writes a review through the transactional API",async()=>{
  const {ctx,rpc}=context();
  const engineer={...ctx,isAdmin:true,role:"engineer",aal:"aal2"};
  const body={file_id:fileId,status:"approved",review_note:"Fictional scan findings",scanned:true};
  await expect(reviewFile(engineer,{...body,scanned:false})).rejects.toThrow();
  await expect(reviewFile({...engineer,role:"sales"},body)).rejects.toMatchObject({status:403});
  expect(rpc).not.toHaveBeenCalled();
  await expect(reviewFile(engineer,body)).resolves.toEqual({ok:true});
  expect(rpc).toHaveBeenCalledWith("review_project_file",{p_file:fileId,p_actor:buyer,p_status:"approved",p_note:body.review_note});
});
