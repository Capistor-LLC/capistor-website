import { randomUUID } from "node:crypto";
import { readFileSync,readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { checkoutParameters } from "../server/stripe-checkout.js";
import { canCheckoutInAed,usdMinorToAedMinor } from "../src/commerce/checkoutCurrency.js";
import type { Order } from "../src/commerce/types.js";

const client=randomUUID();
const couponCode="SECONDTEST";
let db:PGlite;
let item:string;
let legacy:{order:string;attempt:string};
async function row<T=Record<string,unknown>>(sql:string,args:unknown[]=[]) {
  return (await db.query<T>(sql,args)).rows[0];
}

async function makeOrder(taxMode="none",taxBps=0) {
  const order=randomUUID();
  const snapshot={kind:"digital",title:"Example board",price_minor:6000,
    tax_mode:taxMode,tax_bps:taxBps,requires_quote:false,agreement_required:false};
  await db.query(`insert into client_orders(id,client_id,item_id,item_snapshot,client_name,billing_address,brief,total_minor,currency,status,accepted_terms,request_key)
    values($1,$2,$3,$4,'Example client','Example address','Example board',$5,'USD','awaiting_payment','Example terms',$6)`,
    [order,client,item,JSON.stringify(snapshot),6000 + Math.round(6000*taxBps/10000),randomUUID()]);
  return order;
}

type Attempt={id:string;total_minor:number;currency:string;presentment_currency:string|null;presentment_minor:number|null;discount_minor:number};
const reserve=(order:string,currency:string|null,code:string|null=null)=>row<Attempt>(
  "select * from public.reserve_stripe_checkout($1,$2,'buyer@example.test',$3,$4)",[order,client,code,currency]);
const settle=(order:string,attempt:string,amount:number,currency:string,invoice:Record<string,unknown>|null=null,external=`cs_${attempt}`)=>row<{ok:boolean}>(
  "select public.settle_order($1,'stripe',$2,$3,$4,$5,$6,$7,p_invoice=>$8::jsonb) as ok",
  [order,randomUUID(),`pi_${attempt}`,amount,currency,attempt,external,invoice?JSON.stringify(invoice):null]);
const reversal=(order:string,attempt:string,amount:number,currency:string,refunded:number,disputed=false)=>row(
  "select public.record_stripe_reversal($1,$2,$3,$4,$5,$6,$7,$8)",
  [order,attempt,`pi_${attempt}`,randomUUID(),amount,currency,refunded,disputed]);

beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key,bucket_id text);
    alter table storage.objects enable row level security;
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
    create function auth.uid() returns uuid language sql as $$select (auth.jwt()->>'sub')::uuid$$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on all functions in schema auth to anon,authenticated,service_role;
  `);
  await db.query("insert into auth.users values($1,'buyer@example.test',now())",[client]);
  for(const file of readdirSync("supabase/migrations").filter(name=>/^\d{4}_.+\.sql$/.test(name) && name.slice(0,4)<="0018").sort()) {
    await db.exec(readFileSync(`supabase/migrations/${file}`,"utf8").replace('create extension if not exists "pgcrypto";',""));
  }
  item=(await row<{id:string}>("select id from shop_items where slug='hardware-idea-review'")).id;
  const order=await makeOrder();
  const {id:attempt}=await row<{id:string}>("select (public.reserve_payment($1,'stripe')).id",[order]);
  legacy={order,attempt};
  await db.exec(readFileSync("supabase/migrations/0019_stripe_aed.sql","utf8"));
  await db.query("insert into checkout_coupons(code,kind,value,created_by) values($1,'fixed_usd',1000,$2)",[couponCode,client]);
},30000);
afterAll(async()=>{ await db.close(); });

describe("fixed AED Stripe presentment",()=>{
  it("uses integer half-up on the actual net USD amount and prints both currencies on the AED invoice",()=>{
    const order={id:"test-id",reference:"CAP-EXAMPLE",currency:"USD",total_minor:6000,
      item_snapshot:{tax_mode:"none",tax_bps:0,title:"Example board"}} as Order;
    expect(usdMinorToAedMinor(6000)).toBe(22035);
    expect(usdMinorToAedMinor(5000)).toBe(18363);
    expect(canCheckoutInAed(order)).toBe(true);
    expect(canCheckoutInAed(order,99)).toBe(false);
    expect(canCheckoutInAed(order,30_000_000)).toBe(false);
    expect(checkoutParameters(order,"buyer@example.test","https://example.test",undefined,undefined,{
      subtotal:5000,expiresAt:1893456000,presentment:{aedMinor:18363,usdMinor:5000},
    })).toMatchObject({
      expires_at:1893456000,adaptive_pricing:{enabled:false},automatic_tax:{enabled:false},payment_method_types:["card"],
      line_items:[{price_data:{unit_amount:18363,currency:"aed"}}],
      invoice_creation:{invoice_data:{custom_fields:[
        {name:"Order reference",value:"CAP-EXAMPLE"},
        {name:"USD order balance",value:"USD 50.00"},
        {name:"Conversion rate",value:"USD 1 = AED 3.6725"},
      ]}},
    });
    expect(()=>checkoutParameters(order,"buyer@example.test","https://example.test",undefined,undefined,{
      subtotal:5000,presentment:{aedMinor:18362,usdMinor:5000},
    })).toThrow("AED checkout is unavailable");
  });

  it("preserves pre-existing Stripe attempts and defaults new payments to USD",async()=>{
    expect(await row("select presentment_currency,presentment_minor from payment_attempts where id=$1",[legacy.attempt]))
      .toEqual({presentment_currency:null,presentment_minor:null});
    await expect(reserve(legacy.order,"AED")).rejects.toThrow("Checkout currency already locked");
    expect((await reserve(legacy.order,null)).id).toBe(legacy.attempt);
    expect(await settle(legacy.order,legacy.attempt,6000,"USD")).toEqual({ok:true});
    expect(await reserve(await makeOrder(),"USD")).toMatchObject({currency:"USD",total_minor:6000,presentment_currency:null,presentment_minor:null});
  });

  it("reserves the promotion and currency once, verifies the genuine AED amount and leaves the ledger in USD",async()=>{
    const order=await makeOrder();
    const first=await reserve(order,"AED",couponCode);
    expect(first).toMatchObject({currency:"USD",total_minor:5000,discount_minor:1000,presentment_currency:"AED",presentment_minor:18363});
    expect(await reserve(order,"AED",couponCode)).toEqual(first);
    await expect(reserve(order,"USD",couponCode)).rejects.toThrow("Checkout currency already locked");
    await expect(settle(order,first.id,5000,"USD")).rejects.toThrow("Payment amount or currency mismatch");
    await expect(settle(order,first.id,18362,"AED")).rejects.toThrow("Payment amount or currency mismatch");
    await expect(settle(order,first.id,18363,"AED",{tax_minor:1,currency:"aed"})).rejects.toThrow("Payment amount or currency mismatch");
    await db.query("update payment_attempts set external_id=$2,state='pending' where id=$1",[first.id,`cs_${first.id}`]);
    await expect(settle(order,first.id,18363,"AED",null,"cs_wrong")).rejects.toThrow("Payment attempt mismatch");
    const invoice={id:"in_fixture",url:"https://example.test/stripe-invoice",currency:"aed",tax_minor:0};
    expect(await settle(order,first.id,18363,"AED",invoice)).toEqual({ok:true});
    expect(await settle(order,first.id,18363,"AED",invoice)).toEqual({ok:false});
    expect(await row("select total_minor,currency,invoice_id,payment_status from client_orders where id=$1",[order]))
      .toEqual({total_minor:5000,currency:"USD",invoice_id:"in_fixture",payment_status:"paid"});
    expect(await row("select count(*)::int as n from order_events where order_id=$1 and title='Stripe charge in AED'",[order])).toEqual({n:1});
    await expect(reversal(order,first.id,5000,"USD",5000)).rejects.toThrow("Payment amount or currency mismatch");
    await reversal(order,first.id,18363,"AED",1000);
    expect(await row("select payment_status from client_orders where id=$1",[order])).toEqual({payment_status:"partially_refunded"});
    await reversal(order,first.id,18363,"AED",18363);
    await reversal(order,first.id,18363,"AED",1000);
    expect(await row("select payment_status,total_minor from client_orders where id=$1",[order])).toEqual({payment_status:"refunded",total_minor:5000});
    expect(await row("select stripe_refunded_minor from payment_attempts where id=$1",[first.id])).toEqual({stripe_refunded_minor:18363});
  });

  it("releases a lost session binding only with matching provider expiry, then permits another currency",async()=>{
    const order=await makeOrder();
    const first=await reserve(order,"AED");
    const expire=(amount:number,currency:string)=>row("select public.expire_stripe_checkout($1,$2,'cs_expired_fixture',$3,$4)",[order,first.id,amount,currency]);
    await expire(6000,"USD");
    await expect(reserve(order,"USD")).rejects.toThrow("Checkout currency already locked");
    await expire(22035,"aed");
    const second=await reserve(order,"USD");
    expect(second.id).not.toBe(first.id);
    expect(second.presentment_currency).toBeNull();
    expect(await row("select state,external_id from payment_attempts where id=$1",[first.id]))
      .toEqual({state:"expired",external_id:"cs_expired_fixture"});
  });

  it("rejects AED for tax-configured orders and rolls back the attempt",async()=>{
    for(const [mode,bps] of [["manual",500],["automatic",0]] as const) {
      const order=await makeOrder(mode,bps);
      await expect(reserve(order,"AED")).rejects.toThrow("AED checkout is unavailable for this order");
      expect(await row("select payment_status from client_orders where id=$1",[order])).toEqual({payment_status:"unpaid"});
      expect(await reserve(order,null)).toMatchObject({currency:"USD",presentment_currency:null});
    }
    expect(await row("select has_function_privilege('service_role','public.settle_order_base(uuid,text,text,text,integer,text,uuid,text,uuid,jsonb)','execute') as bypass"))
      .toEqual({bypass:false});
  });
});
