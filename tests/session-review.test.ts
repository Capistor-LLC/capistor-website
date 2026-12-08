import {it,expect,vi} from "vitest";
import {activityContext,companionSignal,sessionHint,resolvePeriod} from "../server/session-review.js";
import {randomUUID} from "node:crypto";
import type {Context} from "../server/auth.js";
const signal={request_key:randomUUID(),session_id:randomUUID(),billable:true,note:"Task",idle_seconds:12};
it("only accepts scoped companion evidence that matches its activity",()=>{
 for(const reason_code of ["idle","outside","social","unverified","unavailable","manual","end"]){
   expect(companionSignal.safeParse({...signal,active:false,reason_code}).success).toBe(true);
   expect(companionSignal.safeParse({...signal,active:true,category:"research",reason_code}).success).toBe(false);
 }
 const design={...signal,reason_code:"design",category:"design",active:true};
 expect(companionSignal.safeParse(design).success).toBe(true);
 for(const patch of [{idle_seconds:91},{title:"Private"},{url:"example.test"},{category:"research"},{session_id:undefined}])
   expect(companionSignal.safeParse({...design,...patch}).success).toBe(false);
});
it("uses only allowlisted categories and rounded durations, with no charges controlled by AI",async()=>{
 const base={started_at:"2026-12-08T17:00:00Z",ended_at:"2026-12-08T17:02:00Z",reason:"unverified",decision:"pending",note:"secret",name:"private"};
 expect(activityContext([base,{...base,reason:"private.test"}])).toEqual([["unverified",2]]);
 const run=vi.fn().mockResolvedValueOnce({response:"possible_research"}).mockResolvedValueOnce({response:"charge user"}).mockRejectedValueOnce(new Error("Down"));
 expect(await sessionHint([base],{run})).toBe("possible_research");
 expect(JSON.stringify(run.mock.calls)).not.toMatch(/private|secret|2026-/);
 expect(await sessionHint([base],{run})).toBe("unclear");
 expect(await sessionHint([base],{run})).toBe("unclear");
 expect(await sessionHint([{...base,reason:"unavailable"}],{run})).toBe("signal_loss");
 expect(await sessionHint([{...base,decision:"tracked",reason:"design"}],{run})).toBe("clear");
 expect(run).toHaveBeenCalledTimes(3);
});
it("denies customer, sales and non-MFA review actions",async()=>{
 for(const [role,aal] of [["owner","aal1"],["sales","aal2"],[null,"aal1"]]){
   await expect(resolvePeriod({role,aal,isAdmin:aal==="aal2"} as Context,{})).rejects.toMatchObject({status:403});
 }
});
