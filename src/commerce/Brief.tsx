import { consultationSlug } from "./consultation";
import {useCopy,LocaleContext,useLocale,translate,type Translate,localeTag} from "../i18n/locale";
import {useEffect, useState} from "react";
import {useNavigate,Link} from "react-router-dom";
import {useCatalog} from "./context";
import {hasArabic,routes,localIntent,type Intent} from "./intake";
import {money} from "./types";
import {prototypeSlug} from "./prototype";
import {Notice,PageIntro} from "./Shell";
import {api} from "./api";

import {clearBrief,read,save} from "./draft";
export function BriefInput({slug}:{slug:string}){
  const tr=useCopy();
 const [text,setText]=useState(()=>read(slug));
 const call = slug===consultationSlug;
 return <label>{tr(call ? "What question should we work through on the call?" : "Non-confidential project brief")}
   <textarea dir="auto" name="brief" required minLength={call ? 30 : undefined} maxLength={10000} rows={5} value={text} onChange={e=>{setText(e.target.value);save(slug,e.target.value)}}
     placeholder={tr(call ? "Describe the hardware, the issue you’re facing, what you tried and the decision you want to make." : "What should the device do? What do you already have?")} />
   <span className="micro">{tr("Keep drawings and sensitive details for the private workspace. This tab keeps your draft for up to an hour.")}</span>
   {text && <button className="text-link" type="button" onClick={()=>{clearBrief(slug);setText("")}}>{tr("Clear draft")}</button>}
 </label>
}
export function Availability(){
  const tr=useCopy();
 const locale=localeTag(useLocale().lang);
 const [slots,setSlots]=useState<string[]|null>(null);
 useEffect(()=>{let active=true;api<string[]>("consultation-preview").then(v=>{if(active)setSlots(v)}).catch(()=>{if(active)setSlots([])});return()=>{active=false}},[]);
 if(!slots)return <p role="status">{tr("Checking available times…")}</p>;
 return <div className="slot-preview"><strong>{tr("Upcoming 45-minute calls")}</strong>
 {slots.length?<><ul>{slots.map(s=><li key={s}>{new Date(s).toLocaleString(locale,{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZoneName:"short"})}</li>)}</ul><p>{tr("Shown in your time zone. Times can change until you book after payment.")}</p></>:<p>{tr("We can’t show open times right now.")} <a href="mailto:shoaib@capistortechnologies.com">{tr("Check with Shoaib before paying.")}</a></p>}</div>
}
export default function Brief(){
  const tr=useCopy();
 const {items}=useCatalog(),navigate=useNavigate();
 const [idea,setIdea]=useState(""),[extra,setExtra]=useState(""),[timing,setTiming]=useState("");
 const [intent,setIntent]=useState<Intent|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const ui=useLocale();
 const [arabic,setArabic]=useState<Translate|null>(null);
 const inArabic=ui.lang==="ar"||hasArabic(idea);
 const reply=inArabic && arabic ? arabic:tr;
 useEffect(()=>{
   if(inArabic && ui.lang==="en" && !arabic){
     void import("../i18n/ar.json").then(m=>setArabic(()=>translate(m.default))).catch(()=>{});
   }
 },[arabic,inArabic,ui.lang]);
 const item=intent && items.find(i=>i.slug===routes[intent][0]);
 async function suggest(){
   setBusy(true);setMessage("");
   try{
    const res=await fetch("/api/brief",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({idea,consent:true}),signal:AbortSignal.timeout(9000)});
    const result=await res.json();
    if(!res.ok || !Object.prototype.hasOwnProperty.call(routes,result.intent))throw Error();
    setIntent(result.intent);setMessage("AI suggestion · You can change the service below.");
   }catch{setIntent(localIntent(idea));setMessage("AI is unavailable. Here’s a suggestion based on keywords in this tab.")}
   finally{setBusy(false)}
 }
 return <div className="page-wrap narrow">
   <PageIntro label={tr("PROJECT BRIEF")} title={tr("What are you building?")}><p>{tr("Start with the outcome. A few sentences are enough. No account or payment needed to explore.")}</p></PageIntro>
   <Link className="studio-print" to="/services/3d-printing">{tr("3D printing")} · {tr("Calculate a price")} →</Link>
   <div className="panel stack-form">
     <label>{tr("Your idea")}<textarea dir="auto" rows={4} disabled={busy} maxLength={700} value={idea} onChange={e=>{setIdea(e.target.value);setMessage("");setIntent(null)}} placeholder={tr("I have a sketch for a wireless timer and need a working sample.")} /></label>
     {!intent && <><p className="micro">{tr("Leave out names, contact details and confidential information. Only “Suggest with AI” sends this text to Cloudflare Workers AI for service selection.")}</p>
     <div className="actions"><button className="button" disabled={busy||idea.trim().length<10} onClick={suggest}>{busy?tr("Checking…"):tr("Suggest with AI")}</button>
       <button disabled={busy} className="small-button" onClick={()=>setIntent(localIntent(idea))}>{tr("Choose without AI")}</button></div></>}
     {(message||intent) && <LocaleContext.Provider value={inArabic?{lang:"ar",t:reply}:ui}>
     <div className="stack-form" dir={inArabic?"rtl":"ltr"} lang={inArabic?"ar":"en"} aria-live="polite">
     {message && <p role="status">{reply(message)}</p>}
     {intent && inArabic && <div className="brief-answer">
       {/التكلفة|تكلف|سعر|الميزانية|بكم/.test(idea) && <p>ستجد سعر الخدمة أدناه. إذا كان المشروع يتطلّب عرض سعر، نحدّد التكلفة النهائية بعد مراجعة المتطلبات وقبل الدفع.</p>}
       {/متى|المدة|يستغرق|كم يوم|التسليم/.test(idea) && <p>تبدأ مدة التنفيذ بعد الاتفاق على النطاق واستلام الملفات المطلوبة وتوقيع الطرفين وتأكيد الدفع. اذكر الموعد الذي تريده لنراجعه معك.</p>}
       {/السرية|سري|حماية فكرتي|NDA/i.test(idea) && <p>اكتفِ الآن بوصف عام. يمكنك رفع الملفات الخاصة داخل مساحة المشروع بعد توقيع اتفاقية السرية من الطرفين.</p>}
     </div>}
     {intent && <><label>{reply("Suggested service")}<select value={intent} onChange={e=>{setIntent(e.target.value as Intent);setExtra("");setMessage("")}}>
      {(Object.keys(routes) as Intent[]).map(k=>{const offer=items.find(i=>i.slug===routes[k][0]);return offer?<option key={k} value={k}>{reply(offer.title)}</option>:null})}
     </select></label>
     {item ? <><div className="brief-result"><strong>{item.slug===prototypeSlug?reply("Custom quote"):(item.requires_quote?reply("From "):"")+money(item.price_minor,item.currency)}</strong><p>{reply(item.summary)}</p><Link className="text-link" to={"/services/"+item.slug} target="_blank">{reply("See deliverables and exclusions ↗")}</Link></div>
     {item.booking_required && <Availability/>}
     <label>{reply(routes[intent][1])}<textarea dir="auto" rows={3} maxLength={1500} value={extra} onChange={e=>setExtra(e.target.value)}/></label>
     <label>{reply("Target date and budget (optional)")}<input maxLength={150} value={timing} onChange={e=>setTiming(e.target.value)} /></label>
     <div className="brief-result"><strong>{reply("Suggested plan for review")}</strong><ol>{reply(routes[intent][2]).split(" · ").map(s=><li key={s}>{s}</li>)}</ol><p>{reply("You can edit your brief before submitting it. Shoaib confirms the scope and dates.")}</p></div>
     <button className="button" disabled={idea.trim().length<10} onClick={()=>{
       if(!save(item.slug,[idea,extra,timing&&reply("Timing and budget: ")+timing].filter(Boolean).join("\n\n"))){setMessage("Enable session storage or copy your brief and open the service page to continue.");return}
       navigate("/checkout/"+item.slug)
     }}>{reply("Review my brief →")}</button></>:<Notice>{reply("This service isn’t open right now.")} <Link to="/services">{reply("See available services")}</Link></Notice>}</>}
     </div></LocaleContext.Provider>}
   </div>
 </div>
}
