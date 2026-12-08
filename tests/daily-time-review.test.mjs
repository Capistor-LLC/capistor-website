import {expect,it} from "vitest";
import {reviewWindow,summarize} from "../scripts/daily-time-review.mjs";
it("cuts Dubai reports at 9pm and carries unbilled questions without double counting",()=>{
 const window=reviewWindow(new Date("2026-12-08T17:00:00Z"));
 expect(window).toEqual({start:"2026-12-07T17:00:00.000Z",end:"2026-12-08T17:00:00.000Z"});
 expect(reviewWindow(new Date("2026-12-08T16:59:59Z")).end).toBe(window.start);
 const p={session_id:"x",work_sessions:{order_id:"a",source:"companion",billable:true,assessment:"unclear"},started_at:"2026-12-07T16:59:00Z",ended_at:"2026-12-07T17:01:00Z",reason:"unverified",final:true,decision:"pending"};
 const e={kind:"timer",billable:true,order_id:"a",source:"companion:design",seconds:60};
 const r=summarize({window,periods:[p,{...p,reason:"social",decision:"excluded"}],ledger:[e,{...e,source:"companion:research"},{...e,kind:"credit",seconds:-60},{...e,kind:"manual"},{...e,billable:false}],blocks:[{client_orders:{reference:"CAP-FAKE1234"},order_id:"a",authorized_minutes:60,used_seconds:120}]});
 expect(r.projects[0]).toMatchObject({remainingSeconds:3480,manual:60,research:60,design:60,credits:-60,nonbillable:60,netBillable:120,pendingSeconds:60,previousPendingSeconds:60,excluded:{social:60}});
});
