import { expect,it } from "vitest";
import { classifyHourlyActivity,researchDomain } from "../server/hourly-activity.js";
const allowed=new Set(["docs.kicad.org"]);
it('classifies scoped design activity without exposing identifiers',()=>{
 const result=classifyHourlyActivity({bundle:"org.kicad.pcbnew",idleSeconds:2},allowed);
 expect(result).toEqual({active:true,category:"design",reason:"Approved design application"});
 expect(JSON.stringify(result)).not.toContain("kicad");
 for(const idleSeconds of [60,120,NaN,Infinity,-1])
  expect(classifyHourlyActivity({bundle:"org.kicad.pcbnew",idleSeconds},allowed).active).toBe(false);
 expect(classifyHourlyActivity({bundle:null,idleSeconds:0},allowed).active).toBe(false);
 expect(classifyHourlyActivity({bundle:"com.example.unknown",idleSeconds:0},allowed).active).toBe(false);
});
it('requires exact locally opted-in research domains and pauses ordinary/social browsing',()=>{
 expect(classifyHourlyActivity({bundle:"com.google.Chrome",idleSeconds:1,researchHost:"docs.kicad.org"},allowed).category).toBe("research");
 for(const researchHost of [null,"example.org","docs.kicad.org.attacker.example","reddit.com","old.reddit.com"])
  expect(classifyHourlyActivity({bundle:"com.google.Chrome",idleSeconds:1,researchHost},allowed).active).toBe(false);
 expect(classifyHourlyActivity({bundle:"com.google.Chrome",idleSeconds:1,researchHost:"docs.kicad.org"},new Set()).active).toBe(false);
 expect(()=>researchDomain("https://docs.kicad.org/private")).toThrow();
 expect(()=>researchDomain("*.kicad.org")).toThrow();
 expect(()=>researchDomain("youtube.com")).toThrow();
 expect(researchDomain("Docs.KiCad.org.")).toBe("docs.kicad.org");
});
