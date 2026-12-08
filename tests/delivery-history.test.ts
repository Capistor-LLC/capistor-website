import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

let db:PGlite;
const owner=randomUUID(),client=randomUUID(),other=randomUUID();
let item:string;
async function row(sql:string,args:unknown[]=[]){
  return (await db.query<Record<string,unknown>>(sql,args)).rows[0];
}
async function order(){
  const id=randomUUID();
  await db.query(`insert into client_orders(id,client_id,item_id,item_snapshot,client_name,billing_address,brief,total_minor,currency,status,accepted_terms,request_key)
    values($1,$2,$3,'{"kind":"service"}','Fictional client','Local test','PCB review',9900,'USD','in_progress','Test',$4)`,[id,client,item,randomUUID()]);
  return id;
}
async function publish(target:string,version:unknown,rows:unknown,actor=owner,legacy:unknown=null){
  return row("select publish_delivery_checks($1,$2,$3,$4::jsonb,$5::jsonb) as version",
    [target,actor,version,JSON.stringify(rows),legacy?JSON.stringify(legacy):null]);
}
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key,bucket_id text);alter table storage.objects enable row level security;
    create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    grant usage on schema public,auth to anon,authenticated,service_role;`);
  await db.query("insert into auth.users values($1,'shoaib@capistor.com',now()),($2,'client@example.test',now()),($3,'other@example.test',now())",[owner,client,other]);
  for(const migration of ["0001_init","0002_commerce","0003_blog","0004_commerce_operations","0013_delivery_history"])
    await db.exec(readFileSync("supabase/migrations/"+migration+".sql","utf8").replace('create extension if not exists "pgcrypto";',''));
  item=String((await row("select id from shop_items limit 1")).id);
},30000);
afterAll(async()=>{await db.close()});

it("preserves each checklist revision, rejects stale edits, and retains a removed checklist",async()=>{
  const id=await order();
  const firstRows=[{label:"DRC review",status:"attention"}];
  const first=await publish(id,null,firstRows);
  await expect(publish(id,null,[])).rejects.toThrow("version changed");
  const second=await publish(id,first.version,[]);
  expect(second.version).not.toBe(first.version);
  expect((await db.query("select revision,rows from delivery_check_revisions where target_id=$1 order by revision",[id])).rows)
    .toEqual([{revision:1,rows:firstRows},{revision:2,rows:[]}]);
  expect((await row("select count(*)::int as n from order_events where order_id=$1 and kind='delivery_checks'",[id])).n).toBe(2);
  await expect(db.query("update delivery_check_revisions set rows='[]' where version=$1",[first.version])).rejects.toThrow("cannot be edited");
  await expect(db.query("delete from delivery_check_revisions where target_id=$1",[id])).rejects.toThrow("cannot be edited");
});
it("imports an existing R2 revision with its original version, date and check results",async()=>{
  const id=await order(),version=randomUUID(),updatedAt="2026-12-01T10:00:00.000Z";
  const previous={version,updatedAt,updatedBy:owner,rows:[{label:"BOM review",status:"pending"}]};
  await publish(id,version,[{label:"BOM review",status:"passed"}],owner,previous);
  const imported=await row("select version,updated_at,rows,updated_by from delivery_check_revisions where target_id=$1 and revision=1",[id]);
  expect(imported).toMatchObject({version,rows:previous.rows,updated_by:owner});
  expect(new Date(String(imported.updated_at)).toISOString()).toBe(updatedAt);
  await expect(publish(id,version,[],owner,previous)).rejects.toThrow("version changed");
});
it("restricts checklist publication and private history to the server and engineering staff",async()=>{
  const id=await order();
  await expect(publish(id,null,[],client)).rejects.toThrow("Engineering staff");
  await expect(publish(id,null,[{label:"X",status:"passed"},{label:" x ",status:"passed"}])).rejects.toThrow("Invalid delivery checks");
  await db.exec("set role authenticated");
  try{
    await expect(publish(id,null,[])).rejects.toThrow("permission denied");
    await expect(db.query("select * from delivery_check_revisions")).rejects.toThrow("permission denied");
  }finally{await db.exec("reset role")}
});
it("rolls back checklist publication if its order history cannot be recorded",async()=>{
  const id=await order();
  await db.exec("alter table order_events add constraint block_delivery_test check(kind<>'delivery_checks') not valid");
  try{
    await expect(publish(id,null,[])).rejects.toThrow("block_delivery_test");
    expect((await row("select count(*)::int as n from delivery_check_revisions where target_id=$1",[id])).n).toBe(0);
  }finally{await db.exec("alter table order_events drop constraint block_delivery_test")}
});
it("ties approval history to an immutable version and hash and makes retries idempotent",async()=>{
  const id=await order(),file=randomUUID();
  await db.query(`insert into project_files(id,order_id,uploaded_by,filename,mime,size_bytes,sha256,object_key,stage_key,version_label,status)
    values($1,$2,$3,'board-R2.zip','application/octet-stream',10,'hash-R2',$4,$5,'R2','quarantined')`,
    [file,id,owner,"private/"+file,"staging/"+file]);
  const review=(actor=owner)=>row("select review_project_file($1,$2,'approved','Local scan complete') as changed",[file,actor]);
  await expect(review(other)).rejects.toThrow("Engineering staff");
  expect((await review()).changed).toBe(true);
  expect((await review()).changed).toBe(false);
  const events=(await db.query("select detail from order_events where order_id=$1 and title='File released'",[id])).rows;
  expect(events).toEqual([{detail:"board-R2.zip · version R2 · SHA-256 hash-R2: Local scan complete"}]);
  expect((await row("select count(*)::int as n from project_file_reviews where file_id=$1",[file])).n).toBe(1);
  await expect(db.query("update project_files set sha256='changed' where id=$1",[file])).rejects.toThrow("immutable");
  await expect(db.query("update project_files set version_label='R3' where id=$1",[file])).rejects.toThrow("immutable");
  await db.exec("alter table order_events add constraint block_review_test check(title<>'File rejected') not valid");
  try{
    await expect(db.query("select review_project_file($1,$2,'rejected','New issue')",[file,owner])).rejects.toThrow("block_review_test");
    expect((await row("select status from project_files where id=$1",[file])).status).toBe("approved");
  }finally{await db.exec("alter table order_events drop constraint block_review_test")}
  expect((await row("select count(*)::int as n from project_file_reviews where file_id=$1",[file])).n).toBe(1);
});
it("keeps product review decisions even before the release is claimed as an order",async()=>{
  const file=randomUUID();
  await db.query(`insert into project_files(id,item_id,uploaded_by,filename,mime,size_bytes,sha256,object_key,stage_key,status)
    values($1,$2,$3,'board.zip','application/octet-stream',10,'hash',$4,$5,'quarantined')`,
    [file,item,owner,"private/"+file,"staging/"+file]);
  await db.query("select review_project_file($1,$2,'approved','Initial review')",[file,owner]);
  // PGlite can timestamp both transactions in the same millisecond. Keep the fixture chronological.
  await new Promise(resolve=>setTimeout(resolve,5));
  await db.query("select review_project_file($1,$2,'rejected','Later issue')",[file,owner]);
  expect((await db.query("select status,note from project_file_reviews where file_id=$1 order by created_at,id",[file])).rows)
    .toEqual([{status:"approved",note:"Initial review"},{status:"rejected",note:"Later issue"}]);
  await expect(db.query("delete from project_file_reviews where file_id=$1",[file])).rejects.toThrow("cannot be edited");
});
