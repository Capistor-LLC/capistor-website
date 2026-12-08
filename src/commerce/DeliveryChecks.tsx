import { useEffect, useState } from "react";
import { useLocale } from "../i18n/locale";
import { api } from "./api";
import { addPCBChecks, outcomes, pcbChecks, type CheckReport, type CheckRevision, type DeliveryCheck } from "./checklistModel";
import "./delivery-checks.css";

const states={
  pending:["Pending","قيد الانتظار"],passed:["Passed","اجتاز الفحص"],completed:["Completed","مكتمل"],
  attention:["Needs attention","يحتاج إلى مراجعة"],na:["Not applicable","لا ينطبق"],
};
type Loaded=CheckReport & {editable:boolean;history:CheckRevision[]};
export function PublishedChecks({report}:{report?:CheckReport}) {
  const {lang}=useLocale(), ar=lang==="ar";
  if(!report?.rows?.length)return null;
  const applicable=report.rows.filter(row=>row.status!=="na");
  const count=applicable.filter(row=>["passed","completed"].includes(row.status)).length;
  return <section className="qc-report">
    <header><div><h2>{ar?"فحوصات التسليم":"Delivery checks"}</h2>
      <p>{ar?"آخر تحديث":"Updated"} <time dateTime={report.updatedAt}>{new Date(report.updatedAt).toLocaleDateString(ar?"ar-AE":"en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Dubai"})}</time></p></div>
      {applicable.length>0&&<strong>{ar?`${count} من ${applicable.length} مكتملة`:`${count} of ${applicable.length} complete`}</strong>}
    </header>
    <ul>{report.rows.map(({label,status})=><li key={label}>
      <span dir="auto">{ar ? pcbChecks.find(c=>c[0]===label)?.[1]||label : label}</span>
      <span className={"qc-state qc-"+status}>{["passed","completed"].includes(status)&&<span aria-hidden="true">✓ </span>}{states[status][ar?1:0]}</span>
    </li>)}</ul>
  </section>;
}

export function DeliveryChecks({id,source="order"}:{id:string;source?:"order"|"release"}) {
  const {lang}=useLocale(),ar=lang==="ar";
  const t=(en:string,arabic:string)=>ar?arabic:en;
  const [report,setReport]=useState<Loaded>();
  const [draft,setDraft]=useState<DeliveryCheck[]>();
  const [error,setError]=useState(""),[saving,setSaving]=useState(false),[reload,refresh]=useState(0);
  useEffect(()=>{
    let active=true;
    setReport(undefined);setDraft(undefined);setError("");
    api<Loaded>("delivery-checks",{id,source}).then(value=>{if(active)setReport(value);})
      .catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[id,source,reload]);
  const update=(n:number,patch:Partial<DeliveryCheck>)=>setDraft(rows=>rows?.map((r,i)=>i===n?{...r,...patch}:r));
  async function publish() {
    if(saving||!report||!draft)return;
    const names=draft.map(row=>row.label.trim().toLowerCase());
    if(names.includes("")||new Set(names).size!==names.length){
      setError(t("Give each check a different, non-empty name.","أدخل اسمًا مختلفًا وغير فارغ لكل فحص."));return;
    }
    setSaving(true);setError("");
    try{
      const next=await api<Loaded>("publish-delivery-checks",{id,source,version:report.version,rows:draft});
      setReport(next);setDraft(undefined);
    }catch(e){setError((e as Error).message);}
    finally{setSaving(false);}
  }
  return <>
    <PublishedChecks report={report}/>
    {!!report?.history?.length&&<details className="qc-history">
      <summary>{t("Delivery check revision history","سجل إصدارات فحوصات التسليم")} · {report.history.length}</summary>
      {report.history.map(previous=><details key={previous.version}>
        <summary>{t("Revision","الإصدار")} {previous.revision} · {new Date(previous.updatedAt).toLocaleString(ar?"ar-AE":"en-GB",{timeZone:"Asia/Dubai"})}</summary>
        {previous.rows.length?<PublishedChecks report={previous}/>:<p>{t("Published checklist removed","تمت إزالة القائمة المنشورة")}</p>}
      </details>)}
    </details>}
    {error&&<p role="alert">{error} <button className="small-button" onClick={()=>refresh(x=>x+1)}>{t("Reload saved checks","إعادة تحميل الفحوصات")}</button></p>}
    {report?.editable && (draft?<form className="qc-edit" onSubmit={e=>{e.preventDefault();void publish();}}>
      <h3>{t("Edit delivery checks","تعديل فحوصات التسليم")}</h3>
      <p>{t("Only published results are visible to the client. Start with the PCB list or add your own checks.","يرى العميل النتائج المنشورة فقط. ابدأ بقائمة فحوصات اللوحة أو أضف فحوصاتك.")}</p>
      <fieldset disabled={saving}>
        <button type="button" className="small-button" disabled={addPCBChecks(draft).length>60} onClick={()=>setDraft(addPCBChecks(draft))}>{t("Add PCB checklist","إضافة قائمة فحوصات اللوحة")}</button>
        {draft.map((row,i)=><div className="qc-row" key={i}>
          <input aria-label={t("Check","الفحص")+" "+(i+1)} required value={row.label} maxLength={125} placeholder={t("Check name","اسم الفحص")} onChange={e=>update(i,{label:e.target.value})}/>
          <select aria-label={t("Result","النتيجة")+" "+(i+1)} value={row.status} onChange={e=>update(i,{status:e.target.value as DeliveryCheck["status"]})}>
            {outcomes.map(s=><option key={s} value={s}>{states[s][ar?1:0]}</option>)}
          </select>
          <button type="button" className="small-button" aria-label={t("Remove check","حذف الفحص")+" "+(i+1)} onClick={()=>setDraft(draft.filter((_,n)=>n!==i))}>×</button>
        </div>)}
        <button type="button" className="small-button" disabled={draft.length>=60} onClick={()=>setDraft([...draft,{label:"",status:"pending"}])}>{t("+ Add custom check","+ إضافة فحص مخصّص")}</button>
        <div className="qc-submit">
          <button className="button" disabled={!draft.length&&!report.rows.length}>{draft.length?t("Publish checks to client","نشر الفحوصات للعميل"):t("Remove published checklist","إزالة القائمة المنشورة")}</button>
          <button type="button" className="small-button" onClick={()=>{setDraft(undefined);setError("");}}>{t("Cancel","إلغاء")}</button>
        </div>
      </fieldset>
    </form>:<button type="button" className="small-button qc-open" onClick={()=>setDraft(report.rows)}>{report.rows.length?t("Edit delivery checks","تعديل فحوصات التسليم"):t("+ Add delivery checks","+ إضافة فحوصات التسليم")}</button>)}
  </>;
}
