import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendarRange } from "../server/scheduling.js";
import { checkoutParameters } from "../server/stripe-checkout.js";
import { consultationSlug,dubaiDay,dubaiTime,isCalendarDay,monthBounds,monthGrid,shiftDay } from "../src/commerce/consultation.js";
import type { Order } from "../src/commerce/types.js";

const owner=randomUUID(),firstClient=randomUUID(),secondClient=randomUUID();
const service="00000000-0000-4000-8000-000000000009";
let db: PGlite;
let baseDay: string;
let oneHour: Record<string,unknown>;
const legacyOrder=randomUUID();
let legacySlot:string;
let legacyAppointment:string;
let legacyBefore:unknown;
async function row<T>(sql:string,args:unknown[]=[]) { return (await db.query<T>(sql,args)).rows[0]; }

async function migrate(name:string) {
  await db.exec(readFileSync(`supabase/migrations/${name}.sql`,"utf8").replace('create extension if not exists "pgcrypto";',""));
}

async function legacySnapshot() {
  return row(`select to_jsonb(o) as customer_order, to_jsonb(a) as appointment, s.status as slot_status,
    (select jsonb_agg(to_jsonb(n) order by n.id) from notification_outbox n where n.order_id=o.id) as notifications
    from client_orders o join appointments a on a.order_id=o.id join availability_slots s on s.id=a.slot_id where o.id=$1`, [legacyOrder]);
}

async function availability(day: number, hour: number, minutes=45, offset=0) {
  const date=shiftDay(baseDay,day);
  const timestamp=dubaiTime(date+"T"+String(hour).padStart(2,"0")+":"+String(offset).padStart(2,"0"));
  return (await row<{id:string;starts_at:string}>(
    "insert into availability_slots(starts_at,ends_at,created_by) values($1::timestamptz,$1::timestamptz+make_interval(mins=>$2),$3) returning id,starts_at",
    [timestamp,minutes,owner],
  )).id;
}
async function selectTime(client: string, slot: string, question = "I need help choosing a low-power microcontroller for a battery product.") {
  const id=randomUUID();
  return (await row<{id:string}>(
    "select create_call_order_bundle($1::jsonb,'[]'::jsonb,'{}'::uuid[],$2) as id",
    [JSON.stringify({
      id,item_id:service,item_snapshot:oneHour,reference:"CAP-TEST-"+id.slice(0,10),client_id:client,
      client_email:"booking@example.test",client_name:"Booking example",company:"",billing_address:"Example UAE address",
      brief:question,phone_e164:"+971501234567",status:"awaiting_payment",request_key:randomUUID(),total_minor:6000,
      currency:"USD",accepted_terms:"Example terms",accepted_license:"",terms_sha256:"test",privacy_sha256:"test",refund_sha256:"test",
    }),slot],
  )).id;
}
async function confirm(created:string, attempt:string, session:string, amount=6000) {
  return row<{accepted:boolean}>("select settle_order($1,'stripe',$2,$3,$4,'USD',$5,$6) as accepted",
    [created,"local-"+randomUUID(),"payment-"+attempt,amount,attempt,session]);
}
beforeAll(async()=>{
  db = new PGlite();
  await db.exec(`
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key,bucket_id text);
    alter table storage.objects enable row level security;
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
    create function auth.uid() returns uuid language sql as $$select (auth.jwt()->>'sub')::uuid$$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on all functions in schema auth to anon,authenticated,service_role;
  `);
  await db.query("insert into auth.users values($1,'staff@example.test',now()),($2,'one@example.test',now()),($3,'two@example.test',now())",[owner,firstClient,secondClient]);
  for (const name of [
    "0001_init","0002_commerce","0003_blog","0004_commerce_operations","0005_marketing_consent_fix",
    "0006_stripe_customers","0007_reschedule_consultation","0008_reschedule_notification",
    "0009_project_meetings","0010_checkout_coupons",
  ]) {
    await migrate(name);
  }
  baseDay=shiftDay(dubaiDay(),2);
  const oldService=await row<{id:string; item:unknown}>("select id,to_jsonb(s) as item from shop_items s where slug='hardware-idea-review'");
  await db.query(`insert into client_orders(id,client_id,item_id,item_snapshot,client_name,billing_address,brief,total_minor,currency,status,payment_status,accepted_terms,request_key)
    values($1,$2,$3,$4,'Example','Test','Review',9900,'USD','in_progress','paid','Example terms',$5)`,
    [legacyOrder,secondClient,oldService.id,JSON.stringify(oldService.item),randomUUID()]);
  legacySlot=await availability(4,20);
  legacyAppointment=(await row<{id:string}>("select book_consultation($1,$2,$3,'Asia/Dubai') as id",[legacyOrder,legacySlot,secondClient])).id;
  legacyBefore=await legacySnapshot();
  await migrate("0015_call_calendar");
  await migrate("0019_stripe_aed");
  oneHour=await row<Record<string,unknown>>("select * from shop_items where slug=$1",[consultationSlug]);
},30000);
afterAll(async()=>{ await db.close(); });

describe("UAE call calendar and Stripe reservation",()=>{
  it("leaves pre-existing appointments, orders and notices intact when upgrading",async()=>{
    expect(legacyBefore).toMatchObject({appointment:{id:legacyAppointment,slot_id:legacySlot},slot_status:"booked"});
    expect(await legacySnapshot()).toEqual(legacyBefore);
    const preview=await row<{status:string}>("select status from calendar_slots($1,$2,60) where id=$3",
      [dubaiTime(shiftDay(baseDay,4)+"T00:00"),dubaiTime(shiftDay(baseDay,5)+"T00:00"),legacySlot]);
    expect(preview.status).toBe("reserved");
  });

  it("uses Dubai dates, real month boundaries and the unmodified 60 USD Stripe total",()=>{
    expect(dubaiDay("2026-12-31T22:00:00Z")).toBe("2027-01-01");
    expect(calendarRange("2026-12")).toEqual({start:"2026-11-30T20:00:00.000Z",end:"2026-12-31T20:00:00.000Z"});
    expect(monthBounds("2026-12",1).month).toBe("2027-01");
    expect(monthGrid("2028-02").filter(cell=>cell.inMonth)).toHaveLength(29);
    expect(isCalendarDay("2027-02-29")).toBe(false);
    expect(()=>calendarRange("2026-99")).toThrow();
    expect(oneHour).toMatchObject({price_minor:6000,currency:"USD",booking_required:true});
    const params=checkoutParameters({id:"example",reference:"CAP-EXAMPLE",total_minor:6000,currency:"USD",item_snapshot:oneHour} as Order,
      "client@example.test","https://example.test",undefined,undefined,{expiresAt:1800000000});
    expect(params).toMatchObject({expires_at:1800000000,payment_method_types:["card"],line_items:[{price_data:{unit_amount:6000}}]});
  });

  it("rolls back the losing request and retains a booking until provider-confirmed settlement",async()=>{
    const slot=await availability(0,10);
    const breakSlot=await availability(0,10,15,45);
    await expect(selectTime(secondClient,slot,"Too short")).rejects.toThrow(/details required/);
    const order=await selectTime(firstClient,slot);
    await expect(selectTime(secondClient,slot)).rejects.toThrow(/Time no longer available/);
    expect((await row<{count:number}>("select count(*)::int as count from client_orders where item_id=$1",[service])).count).toBe(1);
    expect((await row<{status:string}>("select status from availability_slots where id=$1",[breakSlot])).status).toBe("held");
    const preview = await row<{status:string}>("select status from calendar_slots($1,$2,60) where id=$3",
      [dubaiTime(baseDay+"T00:00"),dubaiTime(shiftDay(baseDay,1)+"T00:00"),slot]);
    expect(preview.status).toBe("reserved");
    await expect(row("select reserve_payment($1,'bank')",[order])).rejects.toThrow(/Stripe required/);
    const attempt=await row<{id:string}>("select (reserve_payment($1,'stripe')).id",[order]);
    const r=await row<{state:string; payment_attempt_id:string}>("select state,payment_attempt_id from call_reservations where order_id=$1",[order]);
    expect(r).toEqual({state:"checkout",payment_attempt_id:attempt.id});
    expect(await row("select id from appointments where order_id=$1",[order])).toBeUndefined();
    const paid=await confirm(order,attempt.id,"cs_test_hour");
    expect(paid.accepted).toBe(true);
    expect(await confirm(order,attempt.id,"cs_test_hour")).toMatchObject({accepted:false});
    expect(await row("select extract(epoch from ends_at-starts_at)::int duration,timezone from appointments where order_id=$1",[order]))
      .toEqual({duration:3600,timezone:"Asia/Dubai"});
    expect((await row<{count:number}>("select count(*)::int count from notification_outbox where order_id=$1 and channel='email'",[order])).count).toBe(1);
    expect((await row<{status:string}>("select status from availability_slots where id=$1",[breakSlot])).status).toBe("booked");
  });

  it("releases expired selections immediately and releases Stripe sessions only after verified expiry",async()=>{
    const original=await availability(1,11),recovery=await availability(1,12);
    const order=await selectTime(firstClient,original);
    await db.query("update call_reservations set expires_at=now()-interval '1 minute' where order_id=$1",[order]);
    const alternative=await selectTime(secondClient,original);
    const attempt=(await row<{id:string}>("select (reserve_payment($1,'stripe')).id",[alternative])).id;
    await db.query("update payment_attempts set state='pending',external_id='cs_test_waiting' where id=$1",[attempt]);
    await db.query("update call_reservations set expires_at=now()-interval '1 minute' where order_id=$1 and state='checkout'",[alternative]);
    await row("select expire_call_selections()");
    await expect(row("select choose_call_slot($1,$2,$3)",[alternative,secondClient,recovery])).rejects.toThrow(/Checkout holds this time/);
    await db.query("update payment_attempts set state='expired' where id=$1",[attempt]);
    await expect(row("select choose_call_slot($1,$2,$3)",[alternative,secondClient,recovery])).resolves.toBeDefined();
    expect(await row("select status from availability_slots where id=$1",[original])).toEqual({status:"open"});
  });

  it("keeps the original duration and reschedule notices on both services",async()=>{
    const destination = await availability(3,18);
    const newAppointment = await row<{id:string;order_id:string}>("select id,order_id from appointments order by starts_at limit 1");
    await expect(row("select change_consultation_and_notify($1,$2,'scheduled',$3,'https://example.test','')",[newAppointment.id,owner,destination])).resolves.toMatchObject({change_consultation_and_notify:true});
    expect(await row("select extract(epoch from ends_at-starts_at)::int duration from appointments where id=$1",[newAppointment.id])).toEqual({duration:3600});
    expect(await row("select template_key from notification_outbox where order_id=$1 and template_key='appointment_rescheduled'",[newAppointment.order_id]))
      .toEqual({template_key:"appointment_rescheduled"});
    const legacyDestination=await availability(4,19);
    await expect(row("select change_consultation_and_notify($1,$2,'scheduled',$3,'https://example.test','')",[legacyAppointment,owner,legacyDestination])).resolves.toMatchObject({change_consultation_and_notify:true});
    expect(await row("select extract(epoch from ends_at-starts_at)::int duration from appointments where id=$1",[legacyAppointment])).toEqual({duration:2700});
    expect(await row("select template_key from notification_outbox where order_id=$1 and template_key='appointment_rescheduled'",[legacyOrder]))
      .toEqual({template_key:"appointment_rescheduled"});
  });

  it("keeps an original slot booked when its cancelled appointment is restored",async()=>{
    const appointment=await row<{id:string;slot_id:string}>("select id,slot_id from appointments where order_id=$1",[legacyOrder]);
    await expect(row("select change_consultation($1,$2,'cancelled',null,'','')",[appointment.id,owner])).resolves.toMatchObject({change_consultation:true});
    expect(await row("select status from availability_slots where id=$1",[appointment.slot_id])).toEqual({status:"open"});
    await expect(row("select change_consultation($1,$2,'scheduled',$3,'https://example.test','')",[appointment.id,owner,appointment.slot_id])).resolves.toMatchObject({change_consultation:true});
    expect(await row("select status from availability_slots where id=$1",[appointment.slot_id])).toEqual({status:"booked"});
  });

  it("confirms a one-hour AED payment only at the reserved total and keeps the appointment order in USD",async()=>{
    const slot=await availability(6,15);
    const order=await selectTime(firstClient,slot);
    const attempt=await row<{id:string;presentment_minor:number}>(
      "select id,presentment_minor from reserve_stripe_checkout($1,$2,'booking@example.test',null,'AED')",[order,firstClient]);
    expect(attempt.presentment_minor).toBe(22035);
    await expect(confirm(order,attempt.id,"cs_fixture_aed")).rejects.toThrow("Payment amount or currency mismatch");
    expect(await row("select id from appointments where order_id=$1",[order])).toBeUndefined();
    expect(await row("select settle_order($1,'stripe','fixture_call_aed','pi_fixture_call_aed',22035,'AED',$2,'cs_fixture_aed') as accepted",[order,attempt.id]))
      .toEqual({accepted:true});
    expect(await row("select total_minor,currency,payment_status from client_orders where id=$1",[order]))
      .toEqual({total_minor:6000,currency:"USD",payment_status:"paid"});
    expect(await row("select extract(epoch from ends_at-starts_at)::int as duration from appointments where order_id=$1",[order]))
      .toEqual({duration:3600});
  });
});
