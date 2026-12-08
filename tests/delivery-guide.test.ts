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

import {newGuidePassword, openGuide, sealGuide} from "../server/delivery-guide.js";
test("guide contents require both the original fragment and the separate password",async()=>{
  const token="a".repeat(43), password=newGuidePassword();
  const guide=guideSchema.parse({recipient:"private-recipient",title:"Board",titleAr:"لوحة",description:"A board",descriptionAr:"لوحة",priceUsd:60,revision:2,channel:"fiverr",groups:[{label:"Source",labelAr:"ملفات",files:["board.zip"]}],renders:["/9j/2Q=="]});
  const sealed=await sealGuide(guide,token,password);
  for(const part of [password,token,guide.recipient,"board.zip"]) expect(sealed).not.toContain(part);
  expect(await openGuide(sealed,token,password.toLowerCase().replaceAll("-"," "))).toEqual(guide);
  await expect(deliveryGuide(Buffer.from(token))).rejects.toMatchObject({status:404});
  await expect(deliveryGuide(Buffer.from(JSON.stringify({token})))).rejects.toMatchObject({status:403});
  await expect(openGuide(sealed,token,newGuidePassword())).rejects.toMatchObject({status:403});
  await expect(openGuide(sealed,"b".repeat(43),password)).rejects.toMatchObject({status:403});
  await expect(openGuide(JSON.stringify(guide),token,password)).rejects.toMatchObject({status:403});
  const changed=JSON.parse(sealed);
  changed.data=(changed.data[0]==="A"?"B":"A")+changed.data.slice(1);
  await expect(openGuide(JSON.stringify(changed),token,password)).rejects.toMatchObject({status:403});
});

test("private onboarding copy is encrypted and cannot supply links or extra file fields", async () => {
  const token = "G".repeat(43), password = newGuidePassword();
  const en = { paragraphs:["A personal greeting"], steps:[["Register","Use your own email address."]] };
  const ar = { paragraphs:["رسالة خاصة"], steps:[["التسجيل","استخدم بريدك الإلكتروني."]] };
  const guide = guideSchema.parse({
    recipient:"private-recipient",title:"Board",titleAr:"لوحة",description:"A board",descriptionAr:"لوحة",
    priceUsd:60,revision:2,channel:"direct",groups:[{label:"Source",labelAr:"ملفات",files:["board.zip"]}],
    renders:["/9j/2Q=="], welcome:{en,ar},
  });
  const sealed = await sealGuide(guide,token,password);
  expect(sealed).not.toContain(en.paragraphs[0]);
  expect(await openGuide(sealed,token,password)).toEqual(guide);
  for (const bad of [{url:"https://example.org"},{key:"private/board.zip"},{steps:[]},{steps:[["A","B","C"]]}])
    expect(guideSchema.safeParse({...guide,welcome:{en:{...en,...bad},ar}}).success).toBe(false);
});
