import {confirmedFileNames} from "../server/notifications.js";
import {describe,it,expect} from "vitest";
import {classifySource} from "../src/commerce/attribution.js";
import {versionLabels,nextVersion,supportsVersions} from "../src/commerce/versionModel.js";
import {partsSchema} from "../server/parts.js";
import {proofValid} from "../server/company-licence.js";
import type {ProjectFile,Order} from "../src/commerce/types.js";
import {randomUUID} from "node:crypto";

describe("Arrival categories",()=>{
  it.each([
    ["?utm_source=whatsapp","","whatsapp"],["?utm_source=email","","email"],["?utm_source=link","","shared_link"],
    ["?utm_source=google&utm_medium=cpc","","google_ads"],["","https://www.google.com.sa/search?q=secret","google_referral"],
    ["","https://www.google.com.evil.test","referral"],["","https://github.com/name/project","github"],
    ["","https://www.linkedin.com/feed","linkedin"],["","https://mail.google.com/u/","email"],
    ["","https://www.bing.com/","bing"],["","https://capistortechnologies.com/portal","direct"],
    ["?utm_campaign=news","","campaign"],["?utm_source=private%40test.com","","campaign"],["?q=secret","","direct"],
  ])("classifies %s %s without retaining identifiers",(q,r,want)=>expect(classifySource(q,r)).toBe(want));
});
describe("Private revisions and plans",()=>{
  it("keeps variant labels distinct and sorts numeric versions",()=>{
    expect(versionLabels([..."2,2,10,A1,B1".split(",").map(version_label=>({version_label,status:"approved"})),{version_label:"9",status:"quarantined"}] as ProjectFile[])).toEqual(["B1","A1","10","2"]);
    expect(nextVersion("PCB B · V2.0")).toBe("PCB B · V3.0");
    expect(nextVersion("2")).toBe("V3.0");
  });
  it("separates paid commissioned work from shop purchases",()=>{
    const order={payment_status:"paid",status:"completed",item_id:"test",item_snapshot:{kind:"digital",slug:"private-release-test"}} as Order;
    expect(supportsVersions(order)).toBe(true);
    expect(supportsVersions({...order,payment_status:"refunded"})).toBe(false);
    expect(supportsVersions({...order,item_snapshot:{...order.item_snapshot,slug:"store-design"}})).toBe(false);
  });
  it("rejects duplicate part IDs and staff-only fields in publishable data",()=>{
    const r={id:randomUUID(),name:"Camera",group:"vision",qty:"1",state:"quote",eta:"2026-12-16"};
    const plan={summary:"Review route",note:"",route:"review",rows:[r]};
    expect(partsSchema.safeParse(plan).success).toBe(true);
    expect(partsSchema.safeParse({...plan,rows:[r,r]}).success).toBe(false);
    expect(partsSchema.safeParse({...plan,rows:[{...r,cost:3200}]}).success).toBe(false);
  });
  it("requires a nonce-bound licence challenge",()=>{
    let n=0;while(!proofValid("fixture",n))n++;
    expect(proofValid("other",n)).toBe(false);
  });
});

it("only names files still shared, approved and unchanged when the notice goes out",()=>{
  const saved={id:randomUUID(),filename:"board.zip",sha256:"a".repeat(64),version_label:"2"};
  expect(confirmedFileNames([saved],[{...saved}])).toEqual(["board.zip"]);
  expect(confirmedFileNames([saved],[])).toEqual([]);
  for(const changed of [{id:randomUUID()},{sha256:"b".repeat(64)},{filename:"new.zip"},{version_label:"3"}]){
    expect(confirmedFileNames([saved],[{...saved,...changed}])).toEqual([]);
  }
});
