import {useCopy,displayLocale} from "../i18n/locale";
import {useState,useEffect} from "react";

import {api} from "./api";
import {downloadAppointment} from "./calendar";
import type {Order,OrderDetail,ProjectFile} from "./types";

export function ProjectAlert({order,userId}:{order:Order;userId?:string}) {
  const tr=useCopy();
  let unread=false;
  if (userId && order.lastIncoming) {
    try { unread=localStorage.getItem("project-read/"+userId+"/"+order.id)!==order.lastIncoming; }
    catch { unread=true; }
  }
  const deadline=order.nextStep;
  const today=new Date(Date.now()+4*3600000).toISOString().slice(0,10);
  const tomorrow=new Date(Date.now()+28*3600000).toISOString().slice(0,10);
  return <>
    {!!order.openChanges && <p className="plan-prompt">{tr("Open changes")} · {order.openChanges}</p>}
    {unread && <p className="plan-prompt"><strong>{tr("New project update")}</strong></p>}
    {deadline && deadline.due<=tomorrow && <p><strong>
      {deadline.due<today?tr("Overdue"):deadline.due===today?tr("Due today"):tr("Due tomorrow")} · {deadline.title}
    </strong></p>}
  </>;
}

function GalleryItem({file}:{file:ProjectFile}) {
  const tr=useCopy();
  const [url,setUrl]=useState("");
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    setError(false);
    api<{url:string}>("download",{file_id:file.id,preview:true})
      .then(r=>{if(active)setUrl(r.url);}).catch(()=>{if(active)setError(true);});
    return ()=>{active=false;};
  },[file.id,retry]);
  return <figure>
    {error ? <button className="small-button" onClick={()=>{setUrl("");setRetry(retry+1);}}>{tr("Retry preview")}</button> :
      !url ? tr("Loading…") : /\.(mp4|mov|webm)$/i.test(file.filename) ?
      <video src={url} controls playsInline preload="metadata" onError={()=>setError(true)}/> :
      <a href={url} target="_blank" rel="noreferrer"><img alt={file.filename} src={url} onError={()=>setError(true)}/></a>}
    <figcaption>{file.filename}</figcaption>
  </figure>;
}

export function Gallery({files}:{files:ProjectFile[]}) {
  const tr=useCopy();
  const [limit,setLimit]=useState(6);
  const media=files.filter(f=>f.status==="approved" && /\.(jpe?g|png|webp|mp4|mov|webm)$/i.test(f.filename)).reverse();
  if(!media.length)return null;
  return <section className="panel">
    <h2>{tr("Project gallery")}</h2>
    <div className="project-gallery">{media.slice(0,limit).map(file=><GalleryItem key={file.id} file={file}/>)}</div>
    {media.length>limit && <button className="small-button" onClick={()=>setLimit(limit+6)}>{tr("Show more")}</button>}
  </section>;
}

type Slot={id:string;starts_at:string;ends_at:string;status:string};
const dubaiTime=()=>new Intl.DateTimeFormat(displayLocale()??"en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Dubai"});
export function ProjectMeetings({data,busy,run}:{data:OrderDetail;busy:boolean;run:(fn:()=>Promise<unknown>)=>Promise<void>}) {
  const tr=useCopy();
  const [slots,setSlots]=useState<Slot[]>([]);
  const [minutes,setMinutes]=useState(120);
  const [error,setError]=useState("");
  const editable=data.canPlan && data.order.status!=="completed";
  useEffect(()=>{
    if(!editable)return;
    let active=true;
    api<{slots:Slot[]}>("calendar").then(r=>{
      if(active)setSlots(r.slots.filter(s=>s.status==="open" && Date.parse(s.ends_at)-Date.parse(s.starts_at)===2700000));
    }).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[editable,data]);
  const starts=new Set(slots.map(s=>Date.parse(s.starts_at)));
  const available=slots.filter(s=>Date.parse(s.starts_at)>Date.now() && (minutes===45 || starts.has(Date.parse(s.starts_at)+3600000)));
  return <section className="panel">
    <h2>{tr("Project meetings")}</h2>
    {data.meetings?.length ? data.meetings.map(m=><article key={m.id} className="project-message">
      <strong>{dubaiTime().format(new Date(m.starts_at))} {tr("UAE ·")} {(Date.parse(m.ends_at)-Date.parse(m.starts_at))/60000} {tr("minutes")}</strong>
      <div className="actions">
        <a className="button" href={m.meeting_url} target="_blank" rel="noreferrer">{tr("Join meeting")}</a>
        <button className="small-button" onClick={()=>downloadAppointment(m,data.order.reference,"Project meeting")}>{tr("Add to calendar")}</button>
        {editable && Date.parse(m.starts_at)>Date.now() && <button disabled={busy} className="small-button" onClick={()=>{
          if(window.confirm(tr("Cancel this meeting and release the reserved time?")))
            void run(()=>api("project-meeting",{order_id:data.order.id,cancel_id:m.id}));
        }}>{tr("Cancel meeting")}</button>}
      </div>
    </article>) : <p>{tr("No upcoming meetings.")}</p>}
    {editable ? <form className="stack-form" onSubmit={e=>{
      e.preventDefault();
      const slot_id=new FormData(e.currentTarget).get("slot");
      void run(()=>api("project-meeting",{order_id:data.order.id,minutes,slot_id}));
    }}>
      <h3>{tr("Schedule a review")}</h3>
      <label>{tr("Duration")}<select value={minutes} onChange={e=>setMinutes(Number(e.target.value))}>
        <option value={120}>{tr("2 hours")}</option><option value={45}>{tr("45 minutes")}</option>
      </select></label>
      <label>{tr("Available time in Dubai")}<select required name="slot" key={minutes+":"+data.meetings?.length} defaultValue="">
        <option value="">{tr("Choose a time")}</option>
        {available.map(slot=><option key={slot.id} value={slot.id}>{dubaiTime().format(new Date(slot.starts_at))}</option>)}
      </select></label>
      {error && <p role="alert">{tr(error)}</p>}
      <p className="micro">{tr("This reserves your calendar and shares a private Jitsi link in the portal. Sign in as host before the call.")}</p>
      <button className="button" disabled={busy||!available.length}>{tr("Schedule meeting")}</button>
    </form> : !data.isAdmin && data.order.status!=="completed" && <form className="stack-form" onSubmit={e=>{
      e.preventDefault();
      const form=e.currentTarget;
      const request=new FormData(form).get("request");
      void run(async()=>{await api("message",{order_id:data.order.id,message:"Meeting request · "+request});form.reset();setError("Request posted in Updates and messages.");});
    }}>
      <label>{tr("Request a meeting")}<textarea required maxLength={1000} name="request" placeholder={tr("Suggest dates, times and your time zone.")}/></label>
      <button disabled={busy} className="button">{tr("Send request to Capistor")}</button>
      {error && <p role="status">{tr(error)}</p>}
    </form>}
  </section>;
}
