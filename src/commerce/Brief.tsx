import {useEffect, useState} from "react";
import {useNavigate,Link} from "react-router-dom";
import {useCatalog} from "./context";
import {routes,localIntent,type Intent} from "./intake";
import {money} from "./types";
import {prototypeSlug} from "./prototype";
import {Notice,PageIntro} from "./Shell";
import {api} from "./api";

import {clearBrief,read,save} from "./draft";
export function BriefInput({slug}:{slug:string}){
 const [text,setText]=useState(()=>read(slug));
 return <label>Non-confidential project brief
   <textarea name="brief" required maxLength={10000} rows={5} value={text} onChange={e=>{setText(e.target.value);save(slug,e.target.value)}} placeholder="What should the device do? What do you already have?" />
   <span className="micro">Keep drawings and sensitive details for the private workspace. This tab keeps your draft for up to an hour.</span>
   {text && <button className="text-link" type="button" onClick={()=>{clearBrief(slug);setText("")}}>Clear draft</button>}
 </label>
}
export function Availability(){
 const [slots,setSlots]=useState<string[]|null>(null);
 useEffect(()=>{let active=true;api<string[]>("consultation-preview").then(v=>{if(active)setSlots(v)}).catch(()=>{if(active)setSlots([])});return()=>{active=false}},[]);
 if(!slots)return <p role="status">Checking available times…</p>;
 return <div className="slot-preview"><strong>Upcoming 45-minute calls</strong>
 {slots.length?<><ul>{slots.map(s=><li key={s}>{new Date(s).toLocaleString(undefined,{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZoneName:"short"})}</li>)}</ul><p>Shown in your time zone. Times can change until you book after payment.</p></>:<p>We can’t show open times right now. <a href="mailto:shoaib@capistortechnologies.com">Check with Shoaib before paying.</a></p>}</div>
}
export default function Brief(){
 const {items}=useCatalog(),navigate=useNavigate();
 const [idea,setIdea]=useState(""),[extra,setExtra]=useState(""),[timing,setTiming]=useState("");
 const [intent,setIntent]=useState<Intent|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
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
   <PageIntro label="PROJECT BRIEF" title="What are you building?"><p>Start with the outcome. A few sentences are enough. No account or payment needed to explore.</p></PageIntro>
   <div className="panel stack-form">
     <label>Your idea<textarea rows={4} disabled={busy} maxLength={700} value={idea} onChange={e=>{setIdea(e.target.value);setMessage("")}} placeholder="I have a sketch for a wireless timer and need a working sample." /></label>
     {!intent && <><p className="micro">Leave out names, contact details and confidential information. Only “Suggest with AI” sends this text to Cloudflare Workers AI for service selection.</p>
     <div className="actions"><button className="button" disabled={busy||idea.trim().length<10} onClick={suggest}>{busy?"Checking…":"Suggest with AI"}</button>
       <button disabled={busy} className="small-button" onClick={()=>setIntent(localIntent(idea))}>Choose without AI</button></div></>}
     {message && <p role="status">{message}</p>}
     {intent && <><label>Suggested service<select value={intent} onChange={e=>{setIntent(e.target.value as Intent);setExtra("");setMessage("")}}>
      {(Object.keys(routes) as Intent[]).map(k=>{const offer=items.find(i=>i.slug===routes[k][0]);return offer?<option key={k} value={k}>{offer.title}</option>:null})}
     </select></label>
     {item ? <><div className="brief-result"><strong>{item.slug===prototypeSlug?"Custom quote":(item.requires_quote?"From ":"")+money(item.price_minor,item.currency)}</strong><p>{item.summary}</p><Link className="text-link" to={"/services/"+item.slug} target="_blank">See deliverables and exclusions ↗</Link></div>
     {item.booking_required && <Availability/>}
     <label>{routes[intent][1]}<textarea rows={3} maxLength={1500} value={extra} onChange={e=>setExtra(e.target.value)}/></label>
     <label>Target date and budget (optional)<input maxLength={150} value={timing} onChange={e=>setTiming(e.target.value)} /></label>
     <div className="brief-result"><strong>Suggested plan for review</strong><ol>{routes[intent][2].split(" · ").map(s=><li key={s}>{s}</li>)}</ol><p>You can edit your brief before submitting it. Shoaib confirms the scope and dates.</p></div>
     <button className="button" disabled={idea.trim().length<10} onClick={()=>{
       if(!save(item.slug,[idea,extra,timing&&"Timing and budget: "+timing].filter(Boolean).join("\n\n"))){setMessage("Enable session storage or copy your brief and open the service page to continue.");return}
       navigate("/checkout/"+item.slug)
     }}>Review my brief →</button></>:<Notice>This service isn’t open right now. <Link to="/services">See available services</Link></Notice>}</>}
   </div>
 </div>
}
