import {WorkerMailer} from 'worker-mailer';
vi.mock('worker-mailer',()=>({LogLevel:{NONE:4},WorkerMailer:{connect:vi.fn()}}));
import { describe, expect, it, vi, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { checkpointEmail, checkpointRequest, projectOrder, respondToCheckpoint, publishCheckpoint, readPlan, revisionId, schedule } from "../server/checkpoints.js";
import { approveCheckpointEmail } from "../server/notifications.js";
import { validateFile } from "../server/policy.js";
import type { Order, OrderEvent } from "../src/commerce/types.js";
import type { Context } from "../server/auth.js";

const order = { id: randomUUID(), reference:"CAP-TEST", payment_status:"paid", status:"in_progress",
  item_snapshot:{kind:"service",agreement_required:false,booking_required:false} } as Order;
const steps = [{title:"Design review",due:"2026-12-10"},{title:"Handover",due:"2026-12-19"}];
const initial = revisionId(order.id,null);
const first = {id:initial,kind:"project_plan",outcome:JSON.stringify(steps)} as OrderEvent;
const request = checkpointRequest.parse({order_id:order.id,revision:initial,change:{action:"reach",note:"Ready for review", files:[]}});
afterEach(()=>{
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("Custom project progress",()=>{
  it("keeps reviews, digital orders and checkout on their existing paths",()=>{
    expect(projectOrder(order)).toBe(true);
    expect(projectOrder({...order,payment_status:"pending"})).toBe(false);
    expect(projectOrder({...order,item_snapshot:{...order.item_snapshot,booking_required:true}})).toBe(false);
    expect(projectOrder({...order,item_snapshot:{...order.item_snapshot,kind:"digital"}})).toBe(false);
  });
  it("requires real dates in order and single-line titles",()=>{
    expect(schedule.safeParse([...steps].reverse()).success).toBe(false);
    expect(schedule.safeParse([{title:"Review",due:"2026-02-30"}]).success).toBe(false);
    expect(schedule.safeParse([{title:"Review\nBcc: bad",due:"2026-02-28"}]).success).toBe(false);
  });
  it("keeps the completed work when upcoming dates change",()=>{
    const done = {kind:"checkpoint",detail:"Board tested",created_at:"2026-12-10",outcome:"[]",id:randomUUID()} as OrderEvent;
    const next = {...steps[1],due:"2026-12-20"};
    const plan = readPlan([first,done,{...first,id:randomUUID(),outcome:JSON.stringify([next])}]);
    expect(plan.completed[0]).toMatchObject({...steps[0],note:"Board tested"});
    expect(plan.remaining).toEqual([next]);
  });
  it("blocks client edits and engineer email approval", async()=>{
    await expect(publishCheckpoint({isAdmin:false} as Context,order,request)).rejects.toMatchObject({status:403});
    await expect(approveCheckpointEmail({isAdmin:true,role:"engineer",aal:"aal2"} as Context,
      {order_id:order.id,event_id:initial})).rejects.toMatchObject({status:403});
  });
  it("allows one concurrent completion, rejects a stale retry and creates no outbound send",async()=>{
    const events = [first];
    const from = vi.fn((table:string)=>{
      expect(table).toBe("order_events");
      const query = {
        select:()=>query,eq:()=>query,in:()=>query,order:()=>query,range:()=>({data:events.slice(),error:null}),
        insert:(row:OrderEvent)=>{
          if(events.some(e=>e.id===row.id)) return {error:{code:"23505"},data:null};
          events.push(row);
          return {data:null,error:null};
        },
      };
      return query;
    });
    const ctx = {isAdmin:true,role:"owner",aal:"aal2",user:{id:randomUUID()},db:{from}} as unknown as Context;
    const result=await Promise.allSettled([publishCheckpoint(ctx,order,request),publishCheckpoint(ctx,order,request)]);
    expect(result.map(r=>r.status).sort()).toEqual(["fulfilled","rejected"]);
    await expect(publishCheckpoint(ctx,order,request)).rejects.toMatchObject({status:409});
    expect(readPlan(events).completed).toHaveLength(1);
    expect(readPlan(events).remaining).toEqual([steps[1]]);
  });
  it("keeps client feedback attached to the original checkpoint without advancing progress",()=>{
    const done={kind:"checkpoint",id:randomUUID(),outcome:"[]",detail:"Ready"} as OrderEvent;
    const feedback={kind:"checkpoint_feedback",outcome:done.id,title:"Changes requested · Design review",detail:"Adjust mounting holes"} as OrderEvent;
    const plan=readPlan([first,done,feedback]);
    expect(plan.completed[0].feedback?.note).toBe(feedback.detail);
    expect(plan.revision).toBe(done.id);
    expect(plan.remaining).toEqual([steps[1]]);
  });
  it("requires the actual client and an explanation to request changes",async()=>{
    const client_id=randomUUID();
    const body={decision:"revise",event_id:randomUUID(),note:" "};
    await expect(respondToCheckpoint({user:{id:randomUUID()}} as Context,{...order,client_id},body)).rejects.toMatchObject({status:403});
    await expect(respondToCheckpoint({user:{id:client_id}} as Context,{...order,client_id},body)).rejects.toMatchObject({status:400});
  });
  it("prepares the sender, reference and private workspace link",()=>{
    vi.stubEnv("APP_ORIGIN","https://capistortechnologies.com");
    const email=checkpointEmail(order,steps[0].title);
    expect(email.from).toContain("shoaib@capistortechnologies.com");
    expect(email.subject).toContain("CAP-TEST");
    expect(email.text).toContain(steps[0].title);
    expect(email.text).toContain("/portal/orders/"+order.id);
  });
  it("sends an approved draft once to the verified order owner even on a repeated click", async()=>{
    vi.stubEnv("APP_ORIGIN","https://capistortechnologies.com");
    vi.stubEnv("STRIPE_MODE","test");
    vi.stubEnv("ALLOW_SANDBOX_EMAIL","true");
    vi.stubEnv("ZOHO_SMTP_PASSWORD","mock");

    const provider=vi.fn().mockResolvedValue(undefined);
    vi.mocked(WorkerMailer.connect).mockResolvedValue({send:provider,close:vi.fn().mockResolvedValue(undefined)} as unknown as WorkerMailer);
    const event = {id:randomUUID(),title:steps[0].title};
    const records:Record<string,unknown> = {order_events:event,client_orders:{...order,client_id:"buyer"}};
    const from = (table:string)=>{
      const query:Record<string,unknown> = {};
      for(const key of ["eq","select","single","maybeSingle","in"]) query[key]=()=>query;
      query.upsert=(value:object,options:object)=>{
        expect(options).toEqual({onConflict:"id",ignoreDuplicates:true});
        records[table] ??= {...value,status:"queued",attempts:0};
        return query;
      };
      query.update=(value:object)=>{
        Object.assign(records[table] as object,value);
        return query;
      };
      query.then=(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:records[table],error:null}).then(resolve);
      return query;
    };
    const getUserById=vi.fn().mockResolvedValue({data:{user:{email:"buyer@example.com",email_confirmed_at:"2026-01-01"}}});
    const ctx={isAdmin:true,role:"owner",aal:"aal2",user:{id:randomUUID()},
      db:{from,auth:{admin:{getUserById}}}} as unknown as Context;
    const input={order_id:order.id,event_id:event.id};
    await approveCheckpointEmail(ctx,input);
    await approveCheckpointEmail(ctx,input);
    expect(getUserById).toHaveBeenCalledWith("buyer");
    expect(provider).toHaveBeenCalledTimes(1);
    const {subject,text}=checkpointEmail(order,event.title);
    expect(provider.mock.calls[0][0]).toMatchObject({subject,text,to:'buyer@example.com',from:{email:'shoaib@capistortechnologies.com'}});
  });
  it("supports short videos and enforces size limits",()=>{
    for(const name of ["test.mp4","test.MOV","test.webm"]) expect(validateFile(name,1024)).toBe(name);
    expect(()=>validateFile("test.mp4",26*1024*1024)).toThrow();
  });
});
