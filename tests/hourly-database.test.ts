import { PGlite } from "@electric-sql/pglite";
import { beforeAll,beforeEach,afterAll,expect,it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
let db:PGlite;let fixtureIndex=0;
const fixtureStart=()=>new Date(Date.now()-(fixtureIndex+1)*3600000).toISOString();
const owner=randomUUID(),client=randomUUID(),other=randomUUID();let item:string;
async function row(sql:string,args:unknown[]=[]){return (await db.query<Record<string,unknown>>(sql,args)).rows[0]}
async function order(enroll=true){
 const id=randomUUID();
 await db.query(`insert into client_orders(id,client_id,item_id,item_snapshot,client_name,billing_address,brief,total_minor,currency,status,accepted_terms,request_key)
 values($1,$2,$3,$4,'Fictional client','Local fixture','Scoped board review',6000,'USD','scoping','Test',$5)`,
 [id,client,item,JSON.stringify({slug:'hourly-engineering',kind:'service',requires_quote:true,agreement_required:true,hourly_policy_version:enroll?'1':undefined}),randomUUID()]);
 return id;
}
async function estimate(id:string,min=15,max=60){const b=await row('select revision from hourly_blocks where order_id=$1',[id]);
 await db.query("select hourly_estimate($1,$2,$3,$4,$5,6000,'Local test scope','External costs excluded')",[id,owner,b.revision,min,max]);
 return (await row('select revision from hourly_blocks where order_id=$1',[id])).revision;
}
async function authorized(minutes=60){const id=await order(),revision=await estimate(id);
 await db.query("select hourly_authorize($1,$2,$3,$4,'Contract','Local fixture contract',$5)",[id,client,revision,minutes,'a'.repeat(64)]);
 await db.query("update hourly_blocks set authorized_at=now()-interval '2 days' where order_id=$1",[id]);
 await db.query("update client_orders set payment_status='paid',status='in_progress' where id=$1",[id]);return id;
}
async function action(id:string,name:string,data:unknown={},actor=owner,key=randomUUID()){
 return db.query('select hourly_action($1,$2,$3,$4,$5::jsonb)',[id,actor,key,name,JSON.stringify(data)]);
}
beforeAll(async()=>{
 db=new PGlite();await db.exec(`create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key,bucket_id text);alter table storage.objects enable row level security;
 create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;create function auth.uid() returns uuid language sql as $$select null::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;`);
 await db.query("insert into auth.users values($1,'shoaib@capistor.com',now()),($2,'fixture@example.test',now()),($3,'other@example.test',now())",[owner,client,other]);
 for(const name of ['0001_init','0002_commerce','0003_blog','0004_commerce_operations','0010_checkout_coupons','0014_hourly','0020_session_review'])
  await db.exec(readFileSync('supabase/migrations/'+name+'.sql','utf8').replace('create extension if not exists "pgcrypto";',''));
 item=String((await row("select id from shop_items where slug='hourly-engineering'")).id);
},30000);
beforeEach(async()=>{fixtureIndex++;await db.exec("update hourly_timers set state='paused'")});
afterAll(async()=>{await db.close()});
it('enrolls only explicitly new hourly orders and protects client authorization',async()=>{
 const legacy=await order(false);expect((await row('select count(*)::int as n from hourly_blocks where order_id=$1',[legacy])).n).toBe(0);
 const id=await order(),revision=await estimate(id);
 await expect(db.query("select hourly_authorize($1,$2,$3,30,'C','Contract',$4)",[id,other,revision,'a'.repeat(64)])).rejects.toThrow();
 await expect(db.query("select hourly_authorize($1,$2,$3,75,'C','Contract',$4)",[id,client,revision,'a'.repeat(64)])).rejects.toThrow('within');
 await db.query("select hourly_authorize($1,$2,$3,30,'C','Contract',$4)",[id,client,revision,'a'.repeat(64)]);
 expect(await row('select authorized_minutes,authorized_total_minor from hourly_blocks where order_id=$1',[id])).toMatchObject({authorized_minutes:30,authorized_total_minor:3000});
 await expect(db.query('update client_orders set total_minor=1 where id=$1',[id])).rejects.toThrow('locked');
 await db.query("select hourly_authorize($1,$2,$3,30,'C','Contract',$4)",[id,client,revision,'a'.repeat(64)]);
 expect((await row("select count(*)::int as n from order_events where order_id=$1 and kind='hourly_authorization'",[id])).n).toBe(1);
});
it('requires paid active work and engineering privileges',async()=>{
 const id=await order();await expect(action(id,'start',{note:'Test',source:'browser',billable:true,category:'design'})).rejects.toThrow('Paid active');
 await expect(action(id,'pause',{},client)).rejects.toThrow('Engineering staff');
 await db.exec('set role authenticated');try{await expect(action(id,'pause')).rejects.toThrow('permission denied');}finally{await db.exec('reset role')}
});
it('caps billable seconds, stops the timer, and queues each threshold exactly once',async()=>{
 const id=await authorized(15);await action(id,'start',{note:'Fictional schematic review',source:'browser',billable:true,category:'design'});
 await db.query("update hourly_timers set accounted_at=clock_timestamp()-interval '1000 seconds',lease_until=clock_timestamp()+interval '30 seconds' where order_id=$1",[id]);
 await action(id,'pause');await action(id,'pause');
 expect(await row('select used_seconds,nonbillable_seconds from hourly_blocks where order_id=$1',[id])).toMatchObject({used_seconds:900,nonbillable_seconds:0});
 expect((await row('select state from hourly_timers where order_id=$1',[id])).state).toBe('paused');
 expect((await db.query('select threshold from hourly_thresholds where order_id=$1 order by threshold',[id])).rows).toEqual([{threshold:50},{threshold:80},{threshold:90},{threshold:100}]);
 const outbox=(await db.query<{payload:{delivery_hold:boolean;authorized_seconds:number;approved_files:unknown[]}}>("select payload from notification_outbox where order_id=$1 and template_key='hourly_usage_summary'",[id])).rows;
 expect(outbox).toHaveLength(4);expect(outbox.every(r=>r.payload.delivery_hold===false&&r.payload.authorized_seconds===900)).toBe(true);
 await action(id,'start',{note:'Extra work',source:'browser',billable:true,category:'design'});
 expect((await row('select used_seconds from hourly_blocks where order_id=$1',[id])).used_seconds).toBe(900);
});
it('bounds abandoned leases and records nonbillable work without consuming paid time',async()=>{
 const id=await authorized();await action(id,'start',{note:'Nonbillable preparation',source:'browser',billable:false,category:'design'});
 await db.query("update hourly_timers set accounted_at=clock_timestamp()-interval '180 seconds',lease_until=clock_timestamp()-interval '90 seconds' where order_id=$1",[id]);
 await action(id,'pause');const b=await row('select used_seconds,nonbillable_seconds from hourly_blocks where order_id=$1',[id]);
 expect(b.used_seconds).toBe(0);expect(Number(b.nonbillable_seconds)).toBeGreaterThanOrEqual(90);expect(Number(b.nonbillable_seconds)).toBeLessThan(92);
 expect((await row('select count(*)::int as n from hourly_thresholds where order_id=$1',[id])).n).toBe(0);
});
it('deduplicates manual retries, rejects overlaps and preserves full-entry credits',async()=>{
 const id=await authorized(),key=randomUUID(),started=fixtureStart();
 const data={note:'Fictional manual review',seconds:600,started_at:started,billable:true};
 await action(id,'manual',data,owner,key);await action(id,'manual',data,owner,key);
 await expect(action(id,'manual',data)).rejects.toThrow('overlaps');
 const e=await row('select id from hourly_time_entries where order_id=$1',[id]);
 await action(id,'credit',{entry_id:e.id,note:'Remove duplicate offline interval'});
 expect((await row('select used_seconds from hourly_blocks where order_id=$1',[id])).used_seconds).toBe(0);
 await expect(action(id,'credit',{entry_id:e.id,note:'Again'})).rejects.toThrow('uncredited');
 await expect(db.query("delete from hourly_time_entries where order_id=$1",[id])).rejects.toThrow('cannot be edited');
});
it('rolls back metering when the summary outbox cannot be written',async()=>{
 const id=await authorized(15);await action(id,'start',{note:'Test',source:'browser',billable:true,category:'design'});
 await db.query("update hourly_timers set accounted_at=clock_timestamp()-interval '500 seconds',lease_until=clock_timestamp()+interval '30 seconds' where order_id=$1",[id]);
 await db.exec("alter table notification_outbox add constraint block_hourly_test check(template_key<>'hourly_usage_summary') not valid");
 try{await expect(action(id,'pause')).rejects.toThrow('block_hourly_test');expect((await row('select used_seconds from hourly_blocks where order_id=$1',[id])).used_seconds).toBe(0);}
 finally{await db.exec('alter table notification_outbox drop constraint block_hourly_test')}
});
it('commits the exact cap on the automatic heartbeat that reaches it',async()=>{
 const id=await authorized(15);await action(id,'start',{note:'Scoped work',source:'browser',billable:true,category:'design'});
 await db.query("update hourly_timers set accounted_at=clock_timestamp()-interval '950 seconds',lease_until=clock_timestamp()+interval '30 seconds' where order_id=$1",[id]);
 await action(id,'heartbeat',{note:'Scoped work',source:'browser',billable:true,category:'design'});
 expect((await row('select used_seconds from hourly_blocks where order_id=$1',[id])).used_seconds).toBe(900);
 expect((await row('select count(*)::int as n from hourly_thresholds where order_id=$1',[id])).n).toBe(4);
});
it('rejects concurrent project tracking and unpaired or revoked native activity',async()=>{
 const first=await authorized(),second=await authorized();
 await action(first,'start',{note:'One project',source:'browser',billable:true,category:'design'});
 await expect(action(second,'start',{note:'Other project',source:'browser',billable:true,category:'design'})).rejects.toThrow('other project');
 await action(first,'pause');
 await expect(action(second,'start',{note:'Native',source:'companion',category:'design',billable:true,token_hash:'missing'})).rejects.toThrow('pairing');
 const tokenHash='a'.repeat(64);
 await db.query("insert into hourly_companion_tokens(token_hash,order_id,actor_id,expires_at) values($1,$2,$3,now()+interval '1 hour')",[tokenHash,second,owner]);
 await action(second,'start',{note:'Native CAD',source:'companion',category:'design',billable:true,token_hash:tokenHash});
 await action(second,'revoke_companion');
 await expect(action(second,'start',{note:'Native CAD',source:'companion',category:'design',billable:true,token_hash:tokenHash})).rejects.toThrow('pairing');
 expect((await row('select state from hourly_timers where order_id=$1',[second])).state).toBe('paused');
});
it('snapshots only selected approved company files in threshold updates',async()=>{
 const id=await authorized(15),approved=randomUUID(),quarantined=randomUUID();
 for(const [file,status] of [[approved,'approved'],[quarantined,'quarantined']])await db.query(`insert into project_files(id,order_id,uploaded_by,filename,mime,size_bytes,sha256,object_key,stage_key,status)
 values($1,$2,$3,'fictional-board.zip','application/octet-stream',5,$4,$5,$6,$7)`,[file,id,owner,'b'.repeat(64),'private/'+file,'staging/'+file,status]);
 await expect(action(id,'update',{findings:'Fictional layout review',files:[quarantined]})).rejects.toThrow('approved deliverables');
 await action(id,'update',{findings:'Fictional layout review',files:[approved]});
 await action(id,'manual',{started_at:fixtureStart(),seconds:500,billable:true,note:'Fictional completed review'});
 const notice=await row("select payload from notification_outbox where order_id=$1 and template_key='hourly_usage_summary'",[id]);
 expect(notice.payload).toMatchObject({threshold:50,findings:'Fictional layout review',approved_files:[{id:approved,filename:'fictional-board.zip',sha256:'b'.repeat(64)}]});
});
it('keeps credits and unused-time reconciliation available after project completion',async()=>{
 const id=await authorized();await action(id,'manual',{started_at:fixtureStart(),seconds:600,billable:true,note:'Completed local fixture'});
 await db.query("update client_orders set status='completed' where id=$1",[id]);
 await action(id,'close',{note:'Unused prepaid time requires review under the agreement'});
 const entry=await row("select id from hourly_time_entries where order_id=$1 and kind='manual'",[id]);
 await action(id,'credit',{entry_id:entry.id,note:'Verified correction after completion'});
 expect(await row('select state,used_seconds,reconciliation_note from hourly_blocks where order_id=$1',[id])).toMatchObject({state:'closed',used_seconds:0,reconciliation_note:'Unused prepaid time requires review under the agreement'});
 await expect(action(id,'start',{note:'Extra work',source:'browser',category:'design',billable:true})).rejects.toThrow('Paid active');
});
it('accepts a verified coupon payment while preserving the agreed time cap and original maximum',async()=>{
 const id=await order(),revision=await estimate(id);
 await db.query("select hourly_authorize($1,$2,$3,60,'Contract','Fixture contract',$4)",[id,client,revision,'a'.repeat(64)]);
 // Fictional test fixture uses the existing no-agreement feature to isolate settlement.
 await db.query("update client_orders set status='awaiting_payment',item_snapshot=item_snapshot||'{\"agreement_required\":false}' where id=$1",[id]);
 const coupon=await row("insert into checkout_coupons(code,kind,value,created_by) values('HOURLYTEST','fixed_usd',1000,$1) returning id",[owner]);
 const attempt=await row("select (reserve_coupon_checkout($1,$2,'fixture@example.test','HOURLYTEST')).id",[id,client]);
 await db.query("select settle_order($1,'stripe','evt_hourly_coupon','pi_hourly_coupon',5000,'USD',$2,'cs_hourly_coupon')",[id,attempt.id]);
 expect(await row('select authorized_minutes,authorized_total_minor,funded_total_minor,discount_minor from hourly_blocks where order_id=$1',[id]))
  .toMatchObject({authorized_minutes:60,authorized_total_minor:6000,funded_total_minor:5000,discount_minor:1000});
 expect((await row('select total_minor from client_orders where id=$1',[id])).total_minor).toBe(5000);
 expect(coupon.id).toBeTruthy();
 await expect(db.query('update client_orders set total_minor=4000 where id=$1',[id])).rejects.toThrow('locked');
});

async function signalTick(id:string,session:string,reason:string,key=randomUUID(),actor=owner,extra:Record<string,unknown>={}){
 const fields={source:'browser',note:'Scoped work',billable:true,...extra};
 return db.query('select work_tick($1,$2,$3,$4,$5,$6)',[id,actor,key,session,reason,JSON.stringify(fields)]);
}
async function elapse(id:string,session:string,n:number){
 await db.query("update hourly_timers set accounted_at=clock_timestamp()-make_interval(secs=>$2) where order_id=$1",[id,n]);
 await db.query("update work_sessions set started_at=started_at-make_interval(secs=>$2),last_seen=last_seen-make_interval(secs=>$2) where id=$1",[session,n]);
 await db.query("update work_periods set started_at=started_at-make_interval(secs=>$2),ended_at=ended_at-make_interval(secs=>$2) where session_id=$1",[session,n]);
}
it("excludes idle and background intervals, deduplicates ticks and prevents late restarts",async()=>{
 const id=await authorized(),session=randomUUID(),key=randomUUID();
 await signalTick(id,session,'portal',key);await signalTick(id,session,'portal',key);
 await elapse(id,session,21);
 await signalTick(id,session,'outside');await signalTick(id,session,'portal');
 await elapse(id,session,30);
 await signalTick(id,session,'idle',randomUUID(),owner,{idle_seconds:65});
 await signalTick(id,session,'end');await signalTick(id,session,'end');
 expect(await row('select used_seconds from hourly_blocks where order_id=$1',[id])).toMatchObject({used_seconds:21});
 expect(await row('select assessment from work_sessions where id=$1',[session])).toMatchObject({assessment:"clear"});
 await expect(signalTick(id,session,'portal')).rejects.toThrow('ended');
 await expect(signalTick(id,randomUUID(),'portal',randomUUID(),client)).rejects.toThrow('Engineering staff');
 await expect(signalTick(id,randomUUID(),'research')).rejects.toThrow('Invalid activity');
});
it("keeps unverified companion work off invoices until the same engineer confirms exactly once",async()=>{
 const engineer=randomUUID();
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'design-review@example.test',now())",[engineer]);
 await db.query("insert into staff_members(user_id,role,active) values($1,'engineer',true)",[engineer]);
 const id=await authorized(),session=randomUUID(),data={source:"companion",token_hash:randomUUID()};
 await db.query("insert into hourly_companion_tokens(token_hash,order_id,actor_id,expires_at) values($1,$2,$3,now()+interval '1 hour')",[data.token_hash,id,engineer]);
 const tick=(reason:string)=>signalTick(id,session,reason,randomUUID(),engineer,data);
 await tick("unverified");await elapse(id,session,42);await tick('design');await tick('end');
 const q=await row("select id from work_periods where session_id=$1 and decision='pending'",[session]);
 expect(q.id).toBeTruthy();
 expect(await row('select used_seconds from hourly_blocks where order_id=$1',[id])).toMatchObject({used_seconds:0});
 const resolve=(actor:string,yes:boolean)=>db.query("select work_resolve($1,$2,$3,$4,'Read project datasheet')",[actor,id,q.id,yes]);
 await expect(resolve(client,true)).rejects.toThrow();
 await resolve(engineer,true);await resolve(engineer,true);await expect(resolve(engineer,false)).rejects.toThrow('Already reviewed');
 expect(await row('select used_seconds from hourly_blocks where order_id=$1',[id])).toMatchObject({used_seconds:42});
 await db.exec('set role authenticated');try{await expect(db.query('select * from work_periods')).rejects.toThrow('permission denied');}finally{await db.exec('reset role')}
});
it("does not charge an expired unverified lease tail",async()=>{
 const id=await authorized(),session=randomUUID();await signalTick(id,session,'portal');await elapse(id,session,150);
 await db.query("update hourly_timers set lease_until=now()-interval '60 seconds' where order_id=$1",[id]);
 await db.query("select hourly_reconcile($1)",[id]);await db.exec("select work_sweep()");
 expect(await row('select used_seconds from hourly_blocks where order_id=$1',[id])).toMatchObject({used_seconds:0});
 expect(await row('select end_reason from work_sessions where id=$1',[session])).toMatchObject({end_reason:"expired"});
});
it("does not let a sweep before reconciliation bill the last outstanding lease",async()=>{
 const id=await authorized(),session=randomUUID();await signalTick(id,session,"portal");await elapse(id,session,140);
 await db.query("update hourly_timers set lease_until=now()-interval '50 seconds' where order_id=$1",[id]);
 await db.exec("select work_sweep()");await db.query("select hourly_reconcile($1)",[id]);
 expect(await row("select used_seconds from hourly_blocks where order_id=$1",[id])).toMatchObject({used_seconds:0});
 expect(await row("select state from hourly_timers where order_id=$1",[id])).toMatchObject({state:"paused"});
});
it("holds provisional time through the idle grace and only credits actual confirmed work",async()=>{
 const id=await authorized(),session=randomUUID();await signalTick(id,session,"portal");await elapse(id,session,30);
 await signalTick(id,session,"portal",randomUUID(),owner,{idle_seconds:20});
 expect(await row("select used_seconds from hourly_blocks where order_id=$1",[id])).toMatchObject({used_seconds:10});
 await elapse(id,session,40);
 await signalTick(id,session,"idle",randomUUID(),owner,{idle_seconds:60});
 await signalTick(id,session,"end");
 expect(await row("select used_seconds from hourly_blocks where order_id=$1",[id])).toMatchObject({used_seconds:10});
});
it("releases the project immediately when a paired tracker is revoked",async()=>{
 const id=await authorized(),session=randomUUID(),token_hash=randomUUID();
 await db.query("insert into hourly_companion_tokens(token_hash,order_id,actor_id,expires_at) values($1,$2,$3,now()+interval '1 hour')",[token_hash,id,owner]);
 await signalTick(id,session,"design",randomUUID(),owner,{token_hash,source:"companion"});
 await db.query("select hourly_action($1,$2,$3,'revoke_companion','{}')",[id,owner,randomUUID()]);
 expect(await row("select end_reason from work_sessions where id=$1",[session])).toMatchObject({end_reason:"revoked"});
 const browser=randomUUID();await signalTick(id,browser,"portal");await signalTick(id,browser,"end");
});
