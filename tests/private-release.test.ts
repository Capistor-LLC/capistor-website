import { afterEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { digestFiles, issueRelease, readRelease, releaseCheckout } from "../server/private-release.js";
import type { Context } from "../server/auth.js";

afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});
const item=randomUUID(),ticket={item,revision:2,cents:6000,digest:"0".repeat(64)};
it("requires a time-limited checkout cookie signed for the exact release",()=>{
  vi.stubEnv("R2_SECRET_ACCESS_KEY","unit-test-only");
  vi.useFakeTimers();
  const cookie=issueRelease(ticket);
  expect(cookie).toContain("Secure; HttpOnly; SameSite=Lax; Path=/");
  expect(readRelease(cookie,item)).toMatchObject(ticket);
  expect(()=>readRelease(undefined,item)).toThrow();
  expect(()=>readRelease(cookie.replace(/=./,"=z"),item)).toThrow();
  const other=randomUUID();
  expect(()=>readRelease(cookie.replace(item,other),other)).toThrow();
  vi.advanceTimersByTime(1800001);
  expect(()=>readRelease(cookie,item)).toThrow();
});
it("pins the listed files to exact content, independently of database ordering",()=>{
  const a={id:randomUUID(),sha256:"a"}, b={id:randomUUID(),sha256:"b"};
  expect(digestFiles([a,b])).toBe(digestFiles([b,a]));
  expect(digestFiles([a,b])).not.toBe(digestFiles([a,{...b,sha256:"c"}]));
});
it("resumes an existing order only for the buyer",async()=>{
  vi.stubEnv("R2_SECRET_ACCESS_KEY","unit-test-only");
  const cookie=issueRelease(ticket),buyer=randomUUID();
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{id:item,item_id:item,client_id:buyer},error:null})};
  const ctx=(id:string)=>({db:{from:()=>q},user:{id}} as unknown as Context);
  await expect(releaseCheckout(ctx(buyer),cookie,{item},false)).resolves.toEqual({order:item});
  await expect(releaseCheckout(ctx(randomUUID()),cookie,{item},true)).rejects.toMatchObject({status:409});
});
