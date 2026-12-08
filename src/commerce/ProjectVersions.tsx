import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLocale } from "../i18n/locale";
import {api} from "./api";
import {humanStatus,type OrderDetail} from "./types";
import {changeTypes, isPrivateDelivery, nextVersion,type ChangeKind} from "./versionModel";
import "./project-versions.css";

export function Ownership({data}:{data:OrderDetail}){
  const ar=useLocale().lang==="ar";
  if(!isPrivateDelivery(data.order))return null;
  return <div className="ownership-copy">
    <strong>{ar?"حقوق المشروع لك":"You own this project"}</strong>
    <p>{ar?"تحتفظ بجميع حقوق تصميمك وملفاته، بما يشمل التعديل والتصنيع والبيع والتوزيع. لا تحتفظ كابيستور بأي حقوق ملكية أو إعادة بيع. تحل هذه الشروط محل قيود المتجر الرقمي لهذا المشروع.":data.ownership?.statement||data.order.accepted_license}</p>
    {data.ownership&&<small>{ar?"توضيح الملكية":"Ownership clarification"} · {new Date(data.ownership.recorded_at).toLocaleDateString(ar?"ar-AE":"en-GB",{timeZone:"Asia/Dubai"})}</small>}
  </div>;
}

export function ProjectVersions({data,labels,base,select,customer}:{data:OrderDetail;labels:string[];base:string;select:(v:string)=>void;customer:boolean}){
  const ar=useLocale().lang==="ar";
  const t=(en:string,arabic:string)=>ar?arabic:en;
  const navigate=useNavigate();
  const [kind,setKind]=useState<ChangeKind>("next");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [requestKey]=useState(()=>crypto.randomUUID());
  const o=data.order,rev=o.item_snapshot.project_revision;
  const actions:Record<ChangeKind,string>={
    next:t("Request the next version","طلب إصدار جديد"),amend:t("Amend this version","تعديل هذا الإصدار"),
    variant:t("Create a board variant","إنشاء نسخة مختلفة للوحة"),hole:t("Change a hole size","تعديل قطر ثقب"),
    silkscreen:t("Update the silkscreen","تعديل الطباعة على اللوحة"),issue:t("Report an issue","الإبلاغ عن مشكلة"),
  };
  const revisions=data.revisions||[];
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError("");
    const f=new FormData(e.currentTarget);
    try{
      const {id}=await api<{id:string}>("request-version",{order_id:o.id,base,target:f.get("target"),kind,note:f.get("note"),request_key:requestKey,
        phone_e164:String(f.get("phone")).replace(/[ ()-]/g,""),billing_address:f.get("billing"),accept_terms:f.has("terms")});
      navigate("/portal/orders/"+id+"?tab=hours");
    }catch(err){setError((err as Error).message);setBusy(false);}
  }
  return <section className="version-deck" aria-label={t("Project versions","إصدارات المشروع")}>
    <div className="version-top"><div><h2>{t("Project versions","إصدارات المشروع")}</h2>
      <p className="micro">{t("Each version keeps its files, conversation and activity together.","لكل إصدار ملفاته ومحادثاته وسجلّه.")}</p></div>
      {rev&&<Link className="small-button" to={"/portal/orders/"+rev.parent_id}>{t("Original project","المشروع الأصلي")} · {rev.parent_reference}</Link>}
    </div>
    {!!revisions.length&&<div className="version-rail">{revisions.map(r=><Link key={r.id} aria-current={r.id===o.id?"page":undefined} to={"/portal/orders/"+r.id}>
      <b dir="auto">{r.revision.target}</b><span>{t("From","من")} {r.revision.base} · {humanStatus(r.status)}</span>
    </Link>)}</div>}
    {!!labels.length&&<div className="version-top">
      <label>{t("File set","مجموعة الملفات")} <select value={base} onChange={e=>select(e.target.value)}>
        {labels.map(v=><option key={v} value={v}>{t("Version","الإصدار")} {v}</option>)}
      </select></label>
    </div>}
    {customer&&base&&<details key={base} className="version-request"><summary>{t("Request a change to version","طلب تغيير على الإصدار")} {base}</summary>
      <form className="stack-form" onSubmit={submit}>
        <label>{t("What would you like to do?","ما التغيير المطلوب؟")}<select value={kind} onChange={e=>setKind(e.target.value as ChangeKind)}>{changeTypes.map(k=><option key={k} value={k}>{actions[k]}</option>)}</select></label>
        {kind==="issue"?<><p>{t("Tell us what went wrong. We’ll check it against the agreed scope before discussing any paid work.","صف المشكلة لمراجعتها وفق النطاق المتفق عليه قبل مناقشة أي عمل مدفوع.")}</p>
          <Link className="small-button" to={"/portal/orders/"+o.id+"?tab=history&version="+encodeURIComponent(base)+"#order-follow-up-message"}>{t("Report in the conversation","الإبلاغ في المحادثة")}</Link></>:<>
        <label>{t("New version or variant name","اسم الإصدار أو النسخة")}<input key={base+kind} required name="target" maxLength={70} defaultValue={kind==="next"?nextVersion(base):""} placeholder="PCB B · V3.0"/></label>
        <label>{t("Describe the changes","صف التعديلات")}<textarea name="note" required maxLength={5000}/></label>
        <details open={!o.phone_e164 || !o.billing_address}><summary>{t("Confirm billing details","تأكيد بيانات الفوترة")}</summary>
          <label>{t("Phone with country code","الهاتف مع رمز الدولة")}<input name="phone" defaultValue={o.phone_e164} required type="tel" dir="ltr"/></label>
          <label>{t("Billing address","عنوان الفوترة")}<textarea name="billing" defaultValue={o.billing_address} required maxLength={2000}/></label></details>
        <p>{t("You’ll get an hourly estimate in this project. You choose the time limit and approve the cost before any paid work starts.","ستحصل على تقدير بالساعات داخل المشروع. اختر الحد ووافق على التكلفة قبل بدء العمل المدفوع.")}</p>
        <label className="checkbox"><input required name="terms" type="checkbox"/><span>{t("I confirm my billing details and accept the","أؤكد بيانات الفوترة وأوافق على")} <Link to="/legal/terms" target="_blank">{t("terms","الشروط")}</Link> · <Link to="/legal/privacy" target="_blank">{t("privacy","الخصوصية")}</Link> · <Link to="/legal/refunds" target="_blank">{t("refund policy","سياسة الاسترداد")}</Link>.</span></label>
        <button className="button" disabled={busy}>{t("Request estimate · No charge","طلب تقدير مجاني")}</button>
        {error&&<p role="alert">{error}</p>}</>}
      </form></details>}
  </section>;
}
