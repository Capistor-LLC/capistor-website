import { describe,expect,it } from "vitest";
import { localizedPath, preferredLanguage, languageOf, translate, unprefix } from "../src/i18n/locale.js";
import ar from "../src/i18n/ar.json" with {type:"json"};
import { hasArabic,localIntent,routes } from "../src/commerce/intake.js";

describe("English and Arabic storefront",()=>{
  it("uses the visitor's choice first, then their preferred supported browser language",()=>{
    expect(preferredLanguage(["en-US"],"ar")).toBe("ar");
    expect(preferredLanguage(["ar-BH"],"en")).toBe("en");
    expect(preferredLanguage(["fr","ar-SA","en"],null)).toBe("ar");
    expect(preferredLanguage(["en-AE","ar-KW"],null)).toBe("en");
    expect(preferredLanguage(["ar_QA"],null)).toBe("ar");
    expect(preferredLanguage(["es"],"bogus")).toBe("en");
  });
  it("keeps project, checkout and login paths stable",()=>{
    for(const p of ["/","/cv","/portal/orders/example","/checkout/custom-pcb-design","/login"]){
      const a=localizedPath(p,"ar");
      expect(languageOf(a)).toBe("ar");
      expect(localizedPath(a,"ar")).toBe(a);
      expect(localizedPath(a,"en")).toBe(p);
    }
    expect(localizedPath("/ar//example.org","en")).toBe("/example.org");
    expect(unprefix("/articles")).toBe("/articles");
  });
  it("recognises Arabic enquiries including mixed Arabic and English",()=>{
    expect(hasArabic("احتاج PCB")).toBe(true);
    expect(hasArabic("LED timer")).toBe(false);
    expect(localIntent("أريد نموذجًا أوليًا لجهاز توقيت")).toBe("prototype");
    expect(localIntent("ممكن تراجع لي لوحة PCB قبل التصنيع؟")).toBe("review");
    expect(localIntent("عايز تصميم لوحة إلكترونية")).toBe("board");
    expect(localIntent("أحتاج ملفات التصنيع للوحة")).toBe("files");
    expect(localIntent("أحتاج علبة تحمي الدائرة")).toBe("enclosure");
    expect(localIntent("أبغى استشارة عن المنتج")).toBe("call");
  });
  it("localises each approved follow-up and all of its plan steps",()=>{
    const t=translate(ar);
    for(const [,question,plan] of Object.values(routes)){
      expect(t(question)).toMatch(/\p{Script=Arabic}/u);
      expect(t(plan).split(" · ")).toHaveLength(plan.split(" · ").length);
      for(const step of t(plan).split(" · "))expect(step).toMatch(/\p{Script=Arabic}/u);
    }
    expect(t("Not in the catalogue; unchanged")).toBe("Not in the catalogue; unchanged");
    expect(t("constructor")).toBe("constructor");
  });
});
