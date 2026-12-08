import {expect, test} from "vitest";
import {guideKey, deliveryGuide} from "../server/delivery-guide.js";
import {guideSchema} from "../src/commerce/guideSchema.js";

test("guide tokens only select a digest within the dedicated preview namespace",async()=>{
  const token="a".repeat(43);
  expect(guideKey(token)).toMatch(/^guides\/[a-f0-9]{64}\.json$/);
  expect(guideKey(token)).not.toContain(token);
  for (const bad of ["", "private/"+"x".repeat(35), token+"a", token.slice(1), "../"+"a".repeat(40)]) {
    await expect(deliveryGuide(Buffer.from(bad))).rejects.toMatchObject({status:404});
  }
});
test("a guide is strictly limited to copy, filenames and JPEG preview data",()=>{
  const sample={recipient:"client",title:"Board",titleAr:"لوحة",description:"A board",descriptionAr:"لوحة",priceUsd:60,revision:2,channel:"fiverr",groups:[{label:"Source",labelAr:"ملفات",files:["board.zip"]}],renders:["/9j/2Q=="]};
  expect(guideSchema.parse(sample)).toEqual(sample);
  for(const bad of [{object_key:"private/design"},{url:"https://example.org"},{renders:["UEsDBA=="]},{groups:[{...sample.groups[0],download:"private/source"}]}]){
    expect(guideSchema.safeParse({...sample,...bad}).success).toBe(false);
  }
});
