import { afterEach,expect,it,vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { Context } from "../server/auth.js";
import { estimateSchema,hourlyActionSchema,hourlyCompanionHeartbeat,hourlyEstimate,hourlyPaymentReady,hourlyTime } from "../server/hourly.js";
const mock=vi.hoisted(()=>({getOrder:vi.fn(),database:vi.fn()}));
vi.mock('../server/orders.js',()=>({getOrder:mock.getOrder}));
vi.mock('../server/runtime.js',async original=>({...await original<typeof import('../server/runtime.js')>(),database:mock.database}));
const order=randomUUID(),actor=randomUUID(),revision=randomUUID();
function context(role='engineer',aal='aal2'){
 const query={select:()=>query,eq:()=>query,single:async()=>({data:{state:'authorized',authorized_at:new Date().toISOString(),authorized_total_minor:6000,authorized_minutes:60,used_seconds:0},error:null})};
 const rpc=vi.fn().mockResolvedValue({data:true,error:null});
 return {ctx:{db:{from:()=>query,rpc},user:{id:actor},role,aal,isAdmin:aal==='aal2'} as unknown as Context,rpc};
}
afterEach(()=>vi.clearAllMocks());
it('defaults engineering quotes to sixty dollars and bounds authorization inputs',()=>{
 const body={order_id:order,revision,min_minutes:30,max_minutes:120,scope:'Schematic review',exclusions:'Manufacturing'};
 expect(estimateSchema.parse(body).rate_minor).toBe(6000);
 for(const patch of [{min_minutes:10},{max_minutes:15},{max_minutes:4801},{rate_minor:0}])expect(estimateSchema.safeParse({...body,...patch}).success).toBe(false);
 expect(hourlyActionSchema.safeParse({order_id:order,request_key:randomUUID(),change:{action:'manual',seconds:999999,started_at:new Date().toISOString(),billable:true,note:'Test'}}).success).toBe(false);
});
it('requires engineering MFA before quote/time changes and rejects unpaired native telemetry',async()=>{
 const body={order_id:order,revision,min_minutes:30,max_minutes:60,scope:'Review',exclusions:'Other work'};
 for(const ctx of [context('support').ctx,context('engineer','aal1').ctx]){
  await expect(hourlyEstimate(ctx,body)).rejects.toMatchObject({status:403});
 }
 const {ctx,rpc}=context();mock.getOrder.mockResolvedValue({});
 await expect(hourlyTime(ctx,{order_id:order,request_key:randomUUID(),change:{action:'start',source:'companion',category:'design',billable:true,note:'Review'}})).rejects.toMatchObject({status:400});
 expect(rpc).not.toHaveBeenCalled();
});
it('validates the authorized hourly total before a payment can start',async()=>{
 const {ctx}=context();
 await expect(hourlyPaymentReady(ctx,{id:order,total_minor:6000,item_snapshot:{slug:'hourly-engineering',hourly_policy_version:'1'}})).resolves.toBeUndefined();
 await expect(hourlyPaymentReady(ctx,{id:order,total_minor:3000,item_snapshot:{slug:'hourly-engineering',hourly_policy_version:'1'}})).rejects.toMatchObject({status:409});
});
it('rejects companion requests without a valid scoped token before metering',async()=>{
 await expect(hourlyCompanionHeartbeat(undefined,{})).rejects.toMatchObject({status:401});
 const q={select:()=>q,eq:()=>q,is:()=>q,gt:()=>q,maybeSingle:async()=>({data:null,error:null})};
 mock.database.mockReturnValue({from:()=>q});
 await expect(hourlyCompanionHeartbeat('Hourly '+'a'.repeat(43),{})).rejects.toMatchObject({status:401});
});
it('returns summaries to sales/support without reading timer or task-note ledgers',async()=>{
 const {hourlyView}=await import('../server/hourly.js');
 mock.getOrder.mockResolvedValue({id:order,client_id:randomUUID(),reference:'FICTIONAL',item_snapshot:{slug:'hourly-engineering',hourly_policy_version:'1',scope:'Review',exclusions:'Other work'},status:'in_progress',payment_status:'paid'});
 const q={select:()=>q,eq:()=>q,neq:()=>q,order:()=>q,limit:()=>q,
  single:async()=>({data:{state:'authorized',used_seconds:120,findings:'Client-visible findings'},error:null}),
  then:(resolve:(value:{data:unknown[];error:null})=>unknown)=>Promise.resolve(resolve({data:[],error:null}))};
 const from=vi.fn(()=>q);
 const {ctx}=context('sales');ctx.db={from} as unknown as Context['db'];
 const view=await hourlyView(ctx,{order_id:order});
 expect(view.entries).toEqual([]);expect(view.timer).toBeNull();expect(view.block.findings).toBe('Client-visible findings');
 expect(from).not.toHaveBeenCalledWith('hourly_timers');expect(from).not.toHaveBeenCalledWith('hourly_time_entries');
 expect(JSON.stringify(view)).not.toContain('token');
});
