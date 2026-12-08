import {lazy,Suspense,useEffect,useState} from "react";
import {api} from "./api";
import {useLocale} from "../i18n/locale";
import {stages,routes,type PartRow,type PartView,type PartsPlan} from "./partsModel";
import "./parts.css";
const Simulation=lazy(()=>import("./ProjectSimulation"));
export default function PartsPanel({id,refresh}:{id:string;refresh:()=>Promise<void>}){
  const ar=useLocale().lang==="ar",t=(en:string,a:string)=>ar?a:en;
  const [view,setView]=useState<PartView>(),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false);
  const [message,setMessage]=useState(""),[show,setShow]=useState(false),[error,setError]=useState("");
  const [preview,setPreview]=useState(false),[confirm,setConfirm]=useState(false);
  const [comment,setComment]=useState("");
  useEffect(()=>{
    let active=true;
    api<PartView>("project-parts",{order_id:id,action:"read"}).then(result=>{if(active)setView(result);}).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[id]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  const groups={shared:t("Core components","المكونات الأساسية"),ready:t("Ready-made option","خيار جاهز"),build:t("Custom build option","خيار التصنيع"),vision:t("Vision options","خيارات الرؤية")};
  const status={planned:t("To source","للتوريد"),quote:t("Quote requested","طُلب عرض سعر"),ordered:t("Ordered","تم الطلب"),expected:t("In transit","قيد الشحن"),stock:t("In stock","متوفر"),provided:t("Awaiting handover","بانتظار الاستلام"),optional:t("Alternative","بديل")};
  const saved=t("Draft saved. Only staff can see your changes.","حُفظت المسودة للفريق فقط.");
  const p=view?.plan;
  async function submit(action:string,approved?:boolean){
    if(!view)return;
    setBusy(true);setError("");setMessage("");
    try{
      await api("project-parts",{order_id:id,action,revision:view.revision,...(action==="save"?{data:p}:action==="publish"?{confirm}:{approved,comment})});
      const next=await api<PartView>("project-parts",{order_id:id,action:"read"});
      setView(next);setDirty(false);setConfirm(false);
      setMessage(action==="save"?saved:action==="publish"?t("Published to the project. No email was sent.","نُشر في المشروع دون إرسال بريد."):t("Response recorded.","تم تسجيل ردّك."));
      if(action!=="save")await refresh();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  if(!view||!p)return <p role="status">{error||t("Loading project plan…","جارٍ تحميل الخطة…")}</p>;
  const edit=view.editable&&!preview&&!view.readOnly;
  function update(plan:PartsPlan){setView(v=>v&&({...v,plan}));setMessage("");setDirty(true);setConfirm(false);}
  function patch(part:PartRow,changes:Partial<PartRow>){if(p)update({...p,rows:p.rows.map(r=>r.id===part.id?{...r,...changes}:r)});}
  return <div className="parts-board">
    <section className="panel">
      <div className="parts-head"><h2>{t("Project plan & parts","الخطة والمكونات")}</h2>
        {view.editable&&!view.readOnly&&<button className="small-button" onClick={()=>setPreview(!preview)}>{preview?t("Back to editing","العودة للتحرير"):t("Preview as client","معاينة العميل")}</button>}</div>
      {view.editable&&<p className="parts-state">{dirty?t("Unsaved edits · Save your private draft before leaving the order.","تغييرات غير محفوظة · احفظ مسودتك الخاصة قبل مغادرة الطلب."):!view.published?t("Staff draft · hidden from the client","مسودة داخلية مخفية عن العميل"):view.revision!==view.published?t("Unpublished changes","تغييرات غير منشورة"):t("Published in this project","منشور في المشروع")}</p>}
      {edit?<div className="stack-form"><label>{t("Direction","التوجه")}<textarea disabled={busy} maxLength={2400} rows={5} value={p.summary} onChange={e=>update({...p,summary:e.target.value})}/></label>
        <label>{t("Note for the client","ملاحظة للعميل")}<textarea disabled={busy} maxLength={2400} rows={5} value={p.note} onChange={e=>update({...p,note:e.target.value})}/></label></div>:<>
        <p dir="auto" className="prose-text">{p.summary}</p>{p.note&&<p className="parts-note" dir="auto">{p.note}</p>}</>}
      {view.hasScene&&(show?<Suspense fallback={<p>{t("Loading model…","تحميل النموذج…")}</p>}><Simulation orderId={id}/></Suspense>:<button className="button" onClick={()=>setShow(true)}>{t("Explore the 3D concept","استكشف النموذج ثلاثي الأبعاد")}</button>)}
      {view.response&&<p className="parts-note">{view.response.approved?t("Direction approved","تمت الموافقة"):t("Changes requested","طُلبت تعديلات")} · {new Date(view.response.created_at).toLocaleDateString()}<br/>{view.response.comment}</p>}
      {!view.editable&&!view.readOnly&&!view.response&&<div className="stack-form"><label>{t("Does this match your plan?","هل تتفق الخطة مع تصوّرك؟")}<textarea maxLength={2000} value={comment} onChange={e=>setComment(e.target.value)}/></label>
        <div className="actions"><button className="button" disabled={busy} onClick={()=>void submit("respond",true)}>{t("Confirm direction","تأكيد الخطة")}</button><button className="small-button" disabled={busy||!comment.trim()} onClick={()=>void submit("respond",false)}>{t("Request changes","طلب تعديلات")}</button></div></div>}
    </section>
    <section className="panel"><div className="parts-head"><h2>{t("Tentative parts list","قائمة المكونات المبدئية")}</h2>
      {edit?<select aria-label={t("Build direction","طريقة التنفيذ")} value={p.route} disabled={busy} onChange={e=>update({...p,route:e.target.value as PartsPlan["route"]})}>
        <option value="review">{t("Compare both routes","مقارنة الخيارين")}</option><option value="ready">{groups.ready}</option><option value="build">{groups.build}</option></select>:<b>{p.route==="review"?t("Comparing both routes","مقارنة المسارين"):groups[p.route]}</b>}
      </div><p className="micro">{t("Alternatives are shown separately. Only items marked in stock have been received.","نعرض البدائل بشكل منفصل. لم يتم استلام إلا القطع التي تحمل حالة متوفر.")}</p>
      <fieldset disabled={busy}>{routes.map(g=>{
        const rows=p.rows.filter(r=>r.group===g);
        if(!edit&&(!rows.length||(g==="ready"||g==="build")&&p.route!=="review"&&p.route!==g))return null;
        return <section key={g} className="parts-group"><div className="parts-head"><h3>{groups[g]}</h3><small>{rows.filter(r=>r.state==="stock").length} / {rows.length} {status.stock}</small></div>
          {rows.map(r=><div className="parts-row" key={r.id}>
            {edit?<><input aria-label={t("Component","القطعة")} placeholder={t("Component","القطعة")} maxLength={145} value={r.name} onChange={e=>patch(r,{name:e.target.value})}/>
              <input aria-label={t("Quantity","الكمية")} maxLength={35} value={r.qty} onChange={e=>patch(r,{qty:e.target.value})}/>
              <select aria-label={r.name+" · "+t("Status","الحالة")} value={r.state} onChange={e=>patch(r,{state:e.target.value as PartRow["state"]})}>{stages.map(s=><option key={s} value={s}>{status[s]}</option>)}</select>
              <input type="date" aria-label={t("Expected arrival","الوصول المتوقع")} value={r.eta} onChange={e=>patch(r,{eta:e.target.value})}/>
              <button type="button" aria-label={t("Remove","حذف")+" "+r.name} onClick={()=>update({...p,rows:p.rows.filter(x=>x.id!==r.id)})}>×</button></>:<>
              <strong dir="auto">{r.name}</strong><span dir="auto">{r.qty}</span><span className={"part-stage "+r.state}>{status[r.state]}</span>
              {r.eta&&r.state!=="stock"&&<small>{t("Expected","متوقع")} {r.eta}</small>}</>}
          </div>)}
          {edit&&<button className="text-link" disabled={p.rows.length>=120} onClick={()=>update({...p,rows:[...p.rows,{id:crypto.randomUUID(),name:"",qty:"1",state:"planned",eta:"",group:g}]})}>+ {t("Add part","أضف قطعة")}</button>}
        </section>;
      })}</fieldset>
      {edit&&<div className="parts-save"><button className="button" disabled={!dirty||busy||!p.summary.trim()||!p.rows.length||p.rows.some(r=>!r.name.trim()||!r.qty.trim())} onClick={()=>void submit("save")}>{t("Save private draft","حفظ مسودة خاصة")}</button>
        {view.revision&&view.published!==view.revision&&!dirty&&<details><summary>{t("Publish to client portal…","النشر في بوابة العميل…")}</summary><label className="checkbox"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>{t("I reviewed this plan and want the client to see it.","راجعت الخطة وأريد عرضها للعميل.")}</label>
        <button disabled={busy||!confirm} className="small-button" onClick={()=>void submit("publish")}>{t("Publish without email","النشر دون بريد")}</button></details>}</div>}
    </section>
    <p role="status">{message}</p>{error&&<p role="alert">{error}</p>}
  </div>;
}
