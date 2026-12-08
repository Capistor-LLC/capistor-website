// Local companion classifier. It returns no app identifiers, hostnames or input data.
export type HourlyActivity={active:boolean;category?:"design"|"research";reason:string};
export const designApplications=new Set([
 "org.kicad.kicad","org.kicad.pcbnew","org.kicad.eeschema","org.freecad.FreeCAD",
 "org.openscad.OpenSCAD","com.autodesk.fusion360","com.autodesk.Fusion360",
 "com.autodesk.eagle","com.autodesk.autocad","com.solidworks.eDrawings",
 "com.mcneel.rhinoceros.8","com.mcneel.rhinoceros.7","com.analog.LTspice",
]);
export const researchBrowsers=new Set(["com.google.Chrome","com.apple.Safari"]);
const socialDomains=["facebook.com","instagram.com","tiktok.com","x.com","twitter.com","reddit.com",
 "youtube.com","youtu.be","twitch.tv","discord.com","snapchat.com","pinterest.com","linkedin.com","netflix.com"];
export function researchDomain(value:string){
 const host=value.trim().toLowerCase().replace(/\.$/,"");
 if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)||
  socialDomains.some(domain=>host===domain||host.endsWith("."+domain)))throw Error("Use an exact engineering research hostname. Social and entertainment domains are excluded.");
 return host;
}
export function classifyHourlyActivity(input:{bundle:string|null;idleSeconds:number;researchHost?:string|null},allowedHosts:ReadonlySet<string>):HourlyActivity{
 if(!input.bundle||!Number.isFinite(input.idleSeconds)||input.idleSeconds<0)return {active:false,reason:"Activity detection unavailable"};
 if(input.idleSeconds>=60)return {active:false,reason:"System idle"};
 if(designApplications.has(input.bundle))return {active:true,category:"design",reason:"Approved design application"};
 if(researchBrowsers.has(input.bundle)&&input.researchHost){
  try{const host=researchDomain(input.researchHost);if(allowedHosts.has(host))return {active:true,category:"research",reason:"Opted-in research domain"};}catch{/* Unknown/social hosts fail closed. */}
 }
 return {active:false,reason:"Application or browser tab outside this project allowlist"};
}
