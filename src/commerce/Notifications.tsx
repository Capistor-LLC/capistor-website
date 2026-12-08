import {useCallback,useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {useLocale,displayLocale} from "../i18n/locale";
import {api} from "./api";
import {Notice} from "./Shell";
type Row={id:string;order_id:string|null;channel:string;template_key:string;status:string;attempts:number;last_error:string;created_at:string;sent_at:string|null;not_before:string};
type Queue={configured:boolean;sendingEnabled:boolean;items:Row[]};
const labels:Record<string,[string,string]>={
  appointment_booked:["Booking confirmation","تأكيد الحجز"], staff_appointment_booked:["Staff booking alert","تنبيه حجز للفريق"],
  appointment_rescheduled:["Time changed","تغيير الموعد"], digital_delivery:["Files ready","الملفات جاهزة"],
  checkpoint_reached:["Checkpoint update","تحديث المرحلة"],order_completed_feedback:["Feedback invitation","دعوة للتقييم"],
  hourly_usage_summary:["Hours used","الساعات المستخدمة"],
};
export default function NotificationQueue(){
  const ar=useLocale().lang==="ar", t=(en:string,arabic:string)=>ar?arabic:en;
  const [data,setData]=useState<Queue>(),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [view,setView]=useState("all");
  const load=useCallback(async()=>{setError("");try{setData(await api<Queue>("notifications"));}catch(e){setError((e as Error).message);}},[]);
  useEffect(()=>{void load();},[load]);
  const pending=(r:Row)=>["failed","queued"].includes(r.status);
  const future=(r:Row)=>Date.parse(r.not_before)>Date.now();
  const needsHelp=(r:Row)=>pending(r)&&!future(r)&&(r.status==="failed"||r.attempts>0||Date.parse(r.not_before)<Date.now()-30*60000);
  const email=data?.items.filter(r=>r.channel==="email")??[];
  async function retry(id:string){setBusy(true);try{await api("send-notification",{id});await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <section className="panel">
    <h2>{t("Email delivery","تسليم البريد الإلكتروني")}</h2>
    <p>{t("Booking and file notices go out automatically. Feedback is requested once, three days after completion. Review checkpoint drafts inside each project.","تُرسل تأكيدات الحجز والملفات تلقائيًا. نطلب التقييم مرة واحدة بعد ثلاثة أيام. راجع مسودات المراحل داخل المشروع.")}</p>
    <p className="micro" dir="auto">Zoho · shoaib@capistortechnologies.com · {data?(data.configured&&data.sendingEnabled?t("Enabled","مفعّل"):t("Paused","متوقف")):"…"}</p>
    {error&&<Notice error>{error}</Notice>}
    <div className="actions">{[["all",t("All emails","كل الرسائل"),email.length],["issues",t("Needs attention","يتطلب المراجعة"),email.filter(needsHelp).length],["scheduled",t("Scheduled","مجدول"),email.filter(r=>pending(r)&&future(r)).length]].map(([v,label,n])=><button key={v} className={view===v?"button":"small-button"} aria-pressed={view===v} onClick={()=>setView(String(v))}>{label} · {n}</button>)}
      <button className="text-link" onClick={()=>void load()}>{t("Reload log","إعادة تحميل السجل")}</button></div>
    {!data?<p>{t("Loading…","جارٍ التحميل…")}</p>:<div className="orders-list">{email.filter(r=>view==="all"||(view==="issues"?needsHelp(r):pending(r)&&future(r))).map(r=><article key={r.id} className="panel">
      <h3>{labels[r.template_key]?.[ar?1:0]??r.template_key.replace(/_/g," ")}</h3>
      <p>{r.status==="sent"?t("Accepted by Zoho","قبله زوهو"):r.status==="cancelled"?t("Cancelled","ملغى"):future(r)?t("Scheduled","مجدول"):needsHelp(r)?t("Review delivery","راجع التسليم"):t("Queued automatically","في قائمة الإرسال")} · {new Date(r.sent_at||r.not_before||r.created_at).toLocaleString(displayLocale())}</p>
      {r.last_error&&<p className="micro">{r.last_error}</p>}
      <div className="actions">{r.order_id&&<Link className="small-button" to={"/portal/orders/"+r.order_id}>{t("Open order","فتح الطلب")}</Link>}
      {r.status==="failed"&&r.last_error.includes("before submission")&&r.attempts<3&&!future(r)&&<button className="small-button" disabled={busy||!data.configured||!data.sendingEnabled} onClick={()=>void retry(r.id)}>{t("Retry failed delivery","إعادة محاولة التسليم")}</button>}</div>
    </article>)}</div>}
    {data&&!email.some(r=>view==="all"||(view==="issues"?needsHelp(r):pending(r)&&future(r)))&&<p>{t("No emails in this view.","لا رسائل هنا.")}</p>}
  </section>;
}
