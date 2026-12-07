import {describe,expect,it,vi,beforeEach} from "vitest";
import {canManageFiles,canManageOrders} from "../server/access.js";
import {suggest} from "../server/intake.js";
import {offers,prototypeOffer,prototypeSlug} from "../src/commerce/prototype.js";
import type {ShopItem} from "../src/commerce/types.js";
import {localIntent} from "../src/commerce/intake.js";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("../server/runtime.js",()=>({database:()=>({rpc}),check:(v:unknown)=>v}));
const origin="https://capistortechnologies.com";
function request(idea:string,consent=true,site=origin){
  const body=JSON.stringify({idea,consent});
  return new Request(origin+"/api/brief",{method:"POST",headers:{origin:site,"content-type":"application/json","content-length":String(body.length)},body});
}
const sample="I need a working prototype for a timer";
describe("Project intake",()=>{
  beforeEach(()=>{rpc.mockReset().mockResolvedValue(true)});
  it("only offers a quote based on an active custom design service",()=>{
    const base={id:"existing",published:true,kind:"service",requires_quote:true,slug:"custom-pcb-design"} as ShopItem;
    expect(offers(offers([base]))).toHaveLength(2);
    expect(prototypeOffer(base)).toMatchObject({id:base.id,slug:prototypeSlug,requires_quote:true,agreement_required:true,checkout_enabled:false,booking_required:false});
    expect(()=>prototypeOffer({...base,published:false})).toThrow();
    expect(()=>prototypeOffer({...base,requires_quote:false})).toThrow();
    expect(localIntent(sample)).toBe("prototype");
    expect(localIntent("Check my PCB before I order")).toBe("review");
  });
  it("does not invoke the model without consent, for contact details, or from a different site",async()=>{
    const ai={run:vi.fn()};
    for(const req of [request(sample,false),request(sample,true,"https://example.org"),request("Send to me@example.org"),request("Call +971 555 555 555")]){
      expect((await suggest(req,ai,origin)).ok).toBe(false);
    }
    expect(ai.run).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("enforces a shared budget before a model call and never reflects arbitrary output",async()=>{
    const ai={run:vi.fn().mockResolvedValue({response:"<script>untrusted</script>"})};
    rpc.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await suggest(request(sample),ai,origin)).status).toBe(429);
    expect(ai.run).not.toHaveBeenCalled();
    expect((await suggest(request(sample),ai,origin)).status).toBe(503);
    ai.run.mockResolvedValue({response:"Prototype\n"});
    expect(await (await suggest(request(sample),ai,origin)).json()).toEqual({intent:"prototype"});
  });
  it("handles Arabic service questions and Cloudflare chat-completion responses",async()=>{
    const ai={run:vi.fn().mockResolvedValue({choices:[{message:{content:"review"}}]})};
    expect(await (await suggest(request("أحتاج إلى مراجعة لوحة إلكترونية قبل التصنيع"),ai,origin)).json()).toEqual({intent:"review"});
    expect((await suggest(request("اتصل بي على ٠٥٠ ١٢٣ ٤٥٦٧"),ai,origin)).status).toBe(400);
    expect(ai.run).toHaveBeenCalledTimes(1);
  });
  it("keeps order records and files restricted by role and MFA",()=>{
    const actor={isAdmin:true,aal:"aal2",role:"editor"};
    expect(canManageOrders(actor)).toBe(false);
    expect(canManageFiles(actor,true)).toBe(false);
    expect(canManageFiles(actor,false)).toBe(true);
    expect(canManageOrders({...actor,role:"owner",aal:"aal1"})).toBe(false);
    expect(canManageOrders({...actor,role:"engineer"})).toBe(true);
    expect(canManageFiles({...actor,role:"support"},true)).toBe(false);
  });
});


import {googleSource} from "../src/commerce/attribution.js";
it("only derives a channel from campaign parameters, never retaining identifiers",()=>{
  expect(googleSource("?gclid=secret-click-id","")).toBe("google_ads");
  expect(googleSource("?utm_source=google&utm_medium=cpc","")).toBe("google_ads");
  expect(googleSource("","https://www.google.ae/search?q=private")).toBe("google_referral");
  expect(googleSource("","https://google.com.example.org/")).toBe("");
  expect(googleSource("?email=test@example.com","")).toBe("");
});
