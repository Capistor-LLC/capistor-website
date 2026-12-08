import { useCallback,useEffect,useRef,useState,type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { useCalendarLanguage } from "./calendarLanguage";
import { money } from "./types";
import { hourlyEntryKind,hourlyError } from "./hourlyLanguage";
import "./hourly.css";

type PendingTime={id:string;reason:"unverified"|"unavailable";started:string;ended:string;billable:boolean;hint:string|null};
export type HourlyState={
 review?:PendingTime[];
 block:{order_id:string;revision:string;state:string;rate_minor:number;estimate_min_minutes:number|null;estimate_max_minutes:number|null;
  authorized_minutes:number|null;authorized_total_minor:number|null;funded_total_minor:number|null;discount_minor:number;authorized_at:string|null;used_seconds:number;nonbillable_seconds:number;
  findings:string;file_ids:string[];reconciliation_note:string};
 timer:{actor_id:string;state:string;source:string;category:string;billable:boolean;note:string;accounted_at:string;lease_until:string}|null;
 entries:{id:string;actor_id:string;kind:string;seconds:number;billable:boolean;started_at:string;ended_at:string;note:string;source:string;reverses_id:string|null;created_at:string}[];
 summaries:{threshold:number;created_at:string;notification_id:string}[];
 files:{id:string;filename:string;version_label:string;sha256:string}[];
 order:{id:string;reference:string;status:string;payment_status:string;scope:string;exclusions:string};
 editable:boolean;isClient:boolean;canReconcile:boolean;actor:string;serverNow:string;
};
export default function HourlyPanel({orderId,onChanged,activeTab=true,onShow}:{orderId:string;activeTab?:boolean;onShow?:()=>void;onChanged?:()=>void|Promise<void>}){
 const {locale,rtl,text:t}=useCalendarLanguage();
 const hours=(seconds:number)=>`${(seconds/3600).toFixed(2)} ${t("h","ساعة")}`;
 const timestamp=(value:string)=>new Date(value).toLocaleString(rtl?locale:undefined);
 const amount=(minor:number)=>rtl?new Intl.NumberFormat(locale,{style:"currency",currency:"USD"}).format(minor/100):money(minor,"USD");
 const [data,setData]=useState<HourlyState>(),[error,setError]=useState(""),[busy,setBusy]=useState(false),[now,setNow]=useState(Date.now());
 const [automatic,setAutomatic]=useState(false),[pair,setPair]=useState<{token:string;expiresAt:string}>();
 const serverOffset=useRef(0);
 const session=useRef("");
 const tracking=useRef({note:"",billable:true}),lastActivity=useRef(Date.now()),sending=useRef(false);
 const load=useCallback(async()=>{const result=await api<HourlyState>("hourly",{order_id:orderId});serverOffset.current=Date.parse(result.serverNow)-Date.now();setData(result);},[orderId]);
 useEffect(()=>{if(!activeTab&&!automatic)return;void load().catch(e=>setError(e.message));const poll=setInterval(()=>void load().catch(e=>setError(e.message)),15000);
  const clock=setInterval(()=>setNow(Date.now()),1000);return()=>{clearInterval(poll);clearInterval(clock)};},[load,activeTab,automatic]);
 async function work(action:()=>Promise<unknown>){setBusy(true);setError("");try{await action();await load();await onChanged?.();}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const change=useCallback((value:Record<string,unknown>)=>api<{ok:boolean;capped?:boolean}>("hourly-time",{order_id:orderId,request_key:crypto.randomUUID(),change:value}),[orderId]);
 useEffect(()=>{
  if(!automatic)return;
  let stopped=false,lastSent=Date.now(),previous="portal";
  let session_id=session.current;
  const activity=()=>{lastActivity.current=Date.now()};
  window.addEventListener("wheel",activity,{passive:true});window.addEventListener("pointerdown",activity,{passive:true});window.addEventListener("keydown",activity);
  const check=async()=>{
   if(sending.current||stopped)return;
   const idle_seconds=Math.min(90,Math.max(0,Math.floor((Date.now()-lastActivity.current)/1000)));
   const state=document.visibilityState!=="visible"||!document.hasFocus()?"outside":idle_seconds>=60?"idle":"portal";
   if(state===previous&&Date.now()-lastSent<30000)return;
   if(Date.now()-lastSent>95000)session_id=session.current=crypto.randomUUID();
   sending.current=true;
   try{const result=await change(state==="portal"
      ?{action:previous==="portal"?"heartbeat":"start",session_id,idle_seconds,source:"browser",category:"design",...tracking.current}
      :{action:"pause",session_id,idle_seconds,billable:tracking.current.billable,reason_code:state});
    if(result.capped){if(!stopped)setAutomatic(false);return;}
    previous=state;lastSent=Date.now();if(!stopped)await load();
   }catch(e){if(!stopped){setError((e as Error).message);setAutomatic(false)}}finally{sending.current=false}
  };
  const timer=setInterval(()=>void check(),5000);document.addEventListener("visibilitychange",check);window.addEventListener("blur",check);window.addEventListener("focus",check);
  return()=>{stopped=true;clearInterval(timer);window.removeEventListener("wheel",activity);window.removeEventListener("pointerdown",activity);window.removeEventListener("keydown",activity);
   document.removeEventListener("visibilitychange",check);window.removeEventListener("blur",check);window.removeEventListener("focus",check);if(session.current===session_id)void change({action:"pause",session_id,reason_code:"end"}).catch(()=>{});};
 },[automatic,change,load]);
 function stopTimer(){
   const session_id=session.current;
   session.current="";
   setAutomatic(false);
   void work(()=>change(session_id?{action:"pause",session_id,reason_code:"end"}:{action:"pause"}));
 }
 if(!activeTab) return automatic||error?<aside className="panel hourly-panel">
  {automatic&&<p role="status">{data?.timer?.state==="running"&&Date.parse(data.timer.lease_until)>now+serverOffset.current?t("Tracking this project","تتبّع الوقت لهذا المشروع"):t("Tracking paused while idle","التتبّع متوقف مؤقتًا أثناء الخمول")} · <bdi>{data?.order.reference}</bdi></p>}
  {error&&<p role="alert">{hourlyError(error,rtl)}</p>}
  <div className="actions"><button type="button" className="small-button" onClick={onShow}>{t("Show hours","عرض الساعات")}</button>
  {automatic&&<button type="button" className="small-button" disabled={busy} onClick={stopTimer}>{t("Pause timer","إيقاف المؤقّت مؤقتًا")}</button>}</div>
 </aside>:null;
 if(!data)return <section className="panel hourly-panel"><h2>{t("Engineering hours","ساعات العمل الهندسي")}</h2>{error?<p role="alert">{hourlyError(error,rtl)}</p>:<p>{t("Loading the authorized time record…","جارٍ تحميل سجل ساعات العمل المعتمدة…")}</p>}</section>;
 const b=data.block,paid=data.order.payment_status==="paid",open=paid&&["in_progress","client_review"].includes(data.order.status)&&b.state==="authorized";
 const canAdjust=data.canReconcile&&!!b.authorized_at&&["paid","partially_refunded","refunded","disputed"].includes(data.order.payment_status);
 const budget=(b.authorized_minutes||0)*60;
 const live=data.timer?.state==="running"&&data.timer.billable&&open?
  Math.max(0,Math.floor((Math.min(now+serverOffset.current,Date.parse(data.timer.lease_until))-Date.parse(data.timer.accounted_at))/1000)):0;
 const used=Math.min(budget,b.used_seconds+live),remaining=Math.max(0,budget-used);
 const funded=b.funded_total_minor??b.authorized_total_minor??0;
 const unused=budget?Math.max(0,funded-Math.round(b.used_seconds*funded/budget)):0;
 async function estimate(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);
  await work(()=>api("hourly-estimate",{order_id:orderId,revision:b.revision,min_minutes:Number(f.get("min"))*60,max_minutes:Number(f.get("max"))*60,
   rate_minor:Math.round(Number(f.get("rate"))*100),scope:f.get("scope"),exclusions:f.get("exclusions")}));}
 return <section className="panel hourly-panel" aria-labelledby={"hourly-"+orderId}>
  <h2 id={"hourly-"+orderId}>{t("Engineering hours","ساعات العمل الهندسي")} · <bdi>{data.order.reference}</bdi></h2>
  <p>{t(`Rate ${amount(b.rate_minor)} / hour. The prepaid block limits the time that can be recorded as billable. Extra time needs a separate client authorization.`,`السعر ${amount(b.rate_minor)} لكل ساعة. يمكن احتساب ساعات العمل ضمن الحد المدفوع مسبقًا. تتطلب الساعات الإضافية موافقة منفصلة من العميل.`)}</p>
  {error&&<p role="alert">{hourlyError(error,rtl)}</p>}
  {b.estimate_min_minutes!==null&&<p>{t("Estimated work","الوقت المقدّر للعمل")} <bdi>{b.estimate_min_minutes/60}–{(b.estimate_max_minutes||0)/60}</bdi> {t("hours.","ساعة.")}</p>}
  {data.editable&&data.order.payment_status==="unpaid"&&<details><summary>{t("Prepare or revise the time estimate","إعداد تقدير الساعات أو تعديله")}</summary>
   <form className="stack-form" onSubmit={estimate}><fieldset disabled={busy}>
    <label>{t("Minimum estimated hours","الحد الأدنى للساعات المقدّرة")}<input name="min" type="number" min="0.25" max="80" step="0.25" required defaultValue={(b.estimate_min_minutes||60)/60}/></label>
    <label>{t("Maximum estimated hours","الحد الأقصى للساعات المقدّرة")}<input name="max" type="number" min="0.25" max="80" step="0.25" required defaultValue={(b.estimate_max_minutes||120)/60}/></label>
    <label>{t("Hourly rate (USD)","سعر الساعة بالدولار الأمريكي")}<input name="rate" type="number" min="1" max="10000" step="0.01" required defaultValue={b.rate_minor/100}/></label>
    <label>{t("Work included","الأعمال المشمولة")}<textarea name="scope" dir="auto" required maxLength={10000} defaultValue={data.order.scope}/></label>
    <label>{t("Work excluded","الأعمال غير المشمولة")}<textarea name="exclusions" dir="auto" required maxLength={10000} defaultValue={data.order.exclusions}/></label>
    <p className="micro">{t("Changing an unsigned estimate clears any previous hours authorization. Signed or payment-started work requires a new order.","يؤدي تعديل تقدير غير موقّع إلى إلغاء الموافقة السابقة على الساعات. إذا وُقّع الاتفاق أو بدأت عملية الدفع، يلزم إنشاء طلب جديد.")}</p>
    <button className="button">{t("Save estimate for client approval","حفظ التقدير لإرساله إلى العميل للموافقة")}</button>
   </fieldset></form></details>}
  {data.isClient&&b.state==="awaiting_authorization"&&<form className="stack-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);
   void work(()=>api("hourly-authorize",{order_id:orderId,revision:b.revision,minutes:Number(f.get("hours"))*60,consent:f.has("consent")}));}}>
   <h3>{t("Choose your authorized hours","اختر عدد الساعات التي توافق عليها")}</h3><p className="prose-text" dir="auto">{data.order.scope}</p>
   <label>{t("Maximum hours you authorize","الحد الأقصى للساعات التي توافق عليها")}<input name="hours" type="number" min={(b.estimate_min_minutes||15)/60} max={(b.estimate_max_minutes||15)/60} step="0.25" defaultValue={(b.estimate_min_minutes||15)/60} required
    onChange={e=>{const output=e.currentTarget.form?.querySelector("output");if(output)output.textContent=amount(Math.round(Number(e.currentTarget.value)*b.rate_minor))}}/></label>
   <p>{t("Maximum prepaid amount","الحد الأقصى للمبلغ المدفوع مسبقًا")} <output>{amount(Math.round((b.estimate_min_minutes||15)*b.rate_minor/60))}</output></p>
   <label className="checkbox"><input type="checkbox" name="consent" required/>{t("I authorize this hourly block and maximum charge. I understand that paused, idle and nonbillable time does not consume paid time, unused time remains subject to the agreed refund terms, and extra work needs separate approval.","أوافق على عدد الساعات هذا والحد الأقصى للمبلغ المستحق. أفهم أن فترات التوقف والخمول والعمل غير القابل للفوترة لا تُخصم من الساعات المدفوعة، وأن الساعات غير المستخدمة تخضع لشروط الاسترداد المتفق عليها، وأن الأعمال الإضافية تتطلب موافقة منفصلة.")}</label>
   <button className="button" disabled={busy}>{t("Authorize hours and prepare agreement","اعتماد الساعات وإعداد الاتفاق")}</button>
  </form>}
  {budget>0&&<>{b.discount_minor>0&&<p>{t(`Authorized maximum ${amount(b.authorized_total_minor||0)}. Promotion ${amount(b.discount_minor)}. Verified prepaid amount ${amount(funded)}. Your authorized hours stay the same. Unconsumed prepaid value uses the actual paid amount.`,`الحد الأقصى المعتمد ${amount(b.authorized_total_minor||0)}. الخصم ${amount(b.discount_minor)}. المبلغ المدفوع المؤكّد ${amount(funded)}. يبقى عدد الساعات المعتمدة كما هو، وتُحسب قيمة الساعات غير المستخدمة على أساس المبلغ المدفوع فعليًا.`)}</p>}
   <div className="hourly-totals">
    <div><strong>{hours(budget)}</strong><span>{t("Authorized","الساعات المعتمدة")}</span></div>
    <div><strong>{hours(used)}</strong><span>{t("Recorded + active estimate","الساعات المسجّلة وتقدير الوقت الجاري")}</span></div>
    <div><strong>{hours(remaining)}</strong><span>{t("Time remaining","الساعات المتبقية")}</span></div>
    <div><strong>{amount(unused)}</strong><span>{t("Unconsumed prepaid value","قيمة الساعات غير المستخدمة")}</span></div>
   </div>
   <progress max={budget} value={used} aria-label={t("Authorized engineering time used","ساعات العمل الهندسي المستخدمة من الساعات المعتمدة")}/>
   <p className="micro">{t(`The live estimate includes an active lease. The durable ledger below contains committed time. Nonbillable recorded work ${hours(b.nonbillable_seconds)}. Unconsumed value uses committed time and is a reconciliation amount under your agreement.`,`يشمل التقدير المباشر الوقت الذي يحتسبه المؤقّت حاليًا. يعرض السجل أدناه الساعات المسجّلة نهائيًا. العمل المسجّل غير القابل للفوترة ${hours(b.nonbillable_seconds)}. تُحسب قيمة الساعات غير المستخدمة على أساس الوقت المسجّل نهائيًا، وتُسوّى وفقًا للاتفاق.`)}</p>
   {!paid&&<p>{t("Payment opens after the required agreements are signed by both parties.","يُتاح الدفع بعد أن يوقّع الطرفان على الاتفاقات المطلوبة.")} <Link to={"/portal/orders/"+orderId+"?tab=agreements"}>{t("Review the agreement","راجع الاتفاق")}</Link></p>}
  </>}
  {data.editable&&open&&<>
   <h3>{t("Record scoped work","تسجيل العمل ضمن نطاق الاتفاق")}</h3><p>{t("Tracking follows activity across this order’s tabs. It pauses when this window loses focus or after 60 seconds of inactivity. No screenshots, keystrokes or browsing history are saved. For native CAD work, use the optional companion below.","يتتبّع المتصفّح النشاط في هذه الصفحة فقط، ويتوقف عند إخفائها أو بعد 60 ثانية من الخمول. لا يسجّل لقطات شاشة أو محتوى ضغطات المفاتيح أو سجل التصفّح. يمكنك استخدام التطبيق المرافق الاختياري أدناه عند العمل في برامج التصميم المثبّتة على جهازك.")}</p>
   <p className="micro">{t("Your private activity review uses timing and category changes only. Approved activity is logged automatically. Idle and unrelated periods are excluded. Uncertain intervals never count without your confirmation.","تستخدم المراجعة الخاصة أوقات النشاط وتغيّر فئاته فقط. يُحتسب العمل المعتمد تلقائياً ويُستبعد الخمول والنشاط غير المرتبط. لا تُحتسب الفترات غير المؤكدة قبل موافقتك.")}</p>
   <form className="stack-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);tracking.current={note:String(f.get("note")),billable:f.has("billable")};lastActivity.current=Date.now();
    void work(async()=>{session.current=crypto.randomUUID();const result=await change({action:"start",session_id:session.current,source:"browser",category:"design",...tracking.current});setAutomatic(!result.capped)});}}>
    <label>{t("What scoped work are you doing?","ما العمل الذي تنفّذه ضمن النطاق المتفق عليه؟")}<input name="note" dir="auto" required maxLength={1000} defaultValue={data.timer?.note||t("Project engineering","عمل هندسي على المشروع")}/></label>
    <label className="checkbox"><input name="billable" type="checkbox" defaultChecked/>{t("Consume authorized billable time. Clear for nonbillable work.","احتسب الوقت من الساعات المعتمدة. أزل التحديد للعمل غير القابل للفوترة.")}</label>
    <div className="actions"><button className="button" disabled={busy||automatic}>{t("Start automatic browser tracking","بدء التتبّع التلقائي في المتصفّح")}</button>
     <button type="button" className="small-button" disabled={busy} onClick={stopTimer}>{t("Pause timer","إيقاف المؤقّت مؤقتًا")}</button></div>
   </form>
   <p role="status">{data.timer?.state==="running"&&Date.parse(data.timer.lease_until)>now
    ? data.timer.source==="companion"?t("Timer active via companion.","المؤقّت يعمل عبر التطبيق المرافق."):t("Timer active via browser.","المؤقّت يعمل عبر المتصفّح.")
    : t("Timer paused or idle.","المؤقّت متوقف مؤقتًا أو في حالة خمول.")} {remaining===0&&t("Authorized cap reached. No additional billable time can be added.","تم بلوغ حد الساعات المعتمدة. لا يمكن إضافة ساعات أخرى قابلة للفوترة.")}</p>
   <details><summary>{t("Optional native-work companion","تطبيق مرافق اختياري لتسجيل العمل على الجهاز")}</summary><p>{t("Run the opt-in macOS companion yourself. It checks the frontmost application category and system idle on your device. Only an active/idle flag, design/research category and your task note reach this project. Design tools use a local allowlist. Browser research requires an explicit domain allowlist, inspected locally and never sent or retained. Other apps and social sites pause the timer. Pairing lasts eight hours and can be revoked here.","شغّل التطبيق المرافق على macOS عند رغبتك في استخدامه. يتحقّق على جهازك من فئة التطبيق النشط ومن حالة خمول النظام. يتلقّى المشروع حالة النشاط أو الخمول، وفئة العمل (تصميم أو بحث)، وملاحظتك عن المهمة فقط. تُحدّد أدوات التصميم في قائمة محلية بالتطبيقات المسموح بها. يتطلب البحث في المتصفّح قائمة صريحة بالنطاقات المسموح بها، يتحقّق منها التطبيق محليًا دون إرسالها أو الاحتفاظ بها. يؤدي فتح تطبيقات أخرى أو مواقع التواصل الاجتماعي إلى إيقاف المؤقّت مؤقتًا. يستمر الاقتران ثماني ساعات ويمكن إلغاؤه من هنا.")}</p>
    <p>{t("On your Mac, open","على جهاز Mac، افتح")} <code dir="ltr">scripts/track-project.command</code> {t("from the website folder and enter the pairing code. Allow macOS Automation access only on your own device.","من مجلد الموقع وأدخل رمز الربط. امنح إذن الأتمتة في macOS على جهازك فقط.")}</p>
    <button type="button" className="small-button" disabled={busy} onClick={()=>void work(async()=>{setPair(await api("hourly-companion-pair",{order_id:orderId,consent:true}))})}>{t("I opt in · Create scoped pairing code","أوافق على إنشاء رمز اقتران لهذا المشروع")}</button>
    {pair&&<div><p>{t("Paste this code into the companion prompt. It grants time tracking for this project until","ألصق هذا الرمز عند طلبه في التطبيق المرافق. يتيح الرمز تسجيل الوقت لهذا المشروع حتى")} <bdi>{timestamp(pair.expiresAt)}</bdi>{t(". Keep it private.",". احتفظ به بسرية.")}</p><code className="hourly-secret" dir="ltr">{pair.token}</code><button type="button" className="small-button" onClick={()=>setPair(undefined)}>{t("Hide pairing code","إخفاء رمز الاقتران")}</button></div>}
    <button type="button" className="small-button" disabled={busy} onClick={()=>void work(async()=>{await change({action:"revoke_companion"});setPair(undefined)})}>{t("Opt out and revoke companion access","إلغاء الموافقة وسحب صلاحية التطبيق المرافق")}</button>
   </details>
   <details><summary>{t("Enter completed work manually","إدخال العمل المنجز يدويًا")}</summary><form className="stack-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const form=e.currentTarget;
    void work(async()=>{await change({action:"manual",seconds:Math.round(Number(f.get("minutes"))*60),started_at:new Date(String(f.get("start"))).toISOString(),billable:f.has("billable"),note:f.get("note")});form.reset()});}}>
    <label>{t("Started at","وقت البدء")}<input name="start" type="datetime-local" required/></label><label>{t("Completed minutes","مدة العمل بالدقائق")}<input name="minutes" type="number" min="1" max="480" step="1" required/></label>
    <label>{t("Work performed and reason for manual entry","العمل المنفّذ وسبب الإدخال اليدوي")}<textarea name="note" dir="auto" maxLength={1000} required/></label>
    <label className="checkbox"><input name="billable" type="checkbox" defaultChecked/>{t("Billable within the authorized cap","قابل للفوترة ضمن الساعات المعتمدة")}</label><p>{t("Pause the timer first. Manual intervals cannot overlap recorded work.","أوقف المؤقّت مؤقتًا أولًا. يجب ألا تتداخل الفترة المدخلة يدويًا مع وقت عمل مسجّل.")}</p><button className="button" disabled={busy}>{t("Record completed work","تسجيل العمل المنجز")}</button>
   </form></details>
   <form className="stack-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void work(()=>change({action:"update",findings:f.get("findings"),files:f.getAll("files")}));}}>
    <h3>{t("Findings for the next time update","النتائج التي ستظهر في التحديث المقبل")}</h3><textarea name="findings" dir="auto" maxLength={4000} defaultValue={b.findings} aria-label={t("Engineering findings","النتائج الهندسية")}/>
    <fieldset><legend>{t("Approved deliverables to include","الملفات المعتمدة المراد إرفاقها")}</legend>{data.files.map(file=><label className="checkbox" key={file.id}><input type="checkbox" name="files" value={file.id} defaultChecked={b.file_ids.includes(file.id)}/><span><bdi>{file.filename}</bdi> · <bdi>{file.version_label}</bdi></span></label>)}</fieldset>
    <button className="small-button" disabled={busy}>{t("Save findings and file references","حفظ النتائج ومراجع الملفات")}</button>
   </form>
  </>}
  {data.editable&&!!data.review?.length&&<section className="work-exceptions" aria-labelledby="time-questions">
    <h3 id="time-questions">{t("Time to clarify","فترات تحتاج إلى توضيح")} · {data.review.length}</h3>
    <p>{t("Only you can see these intervals. None has been billed. Confirm actual project work or leave it excluded.","هذه الفترات ظاهرة لك وحدك ولم تُحتسب. أكّد العمل الفعلي على المشروع أو اتركها مستبعدة.")}</p>
    {data.review.map(r=><form className="stack-form" key={r.id} onSubmit={e=>{
       e.preventDefault();const note=new FormData(e.currentTarget).get("work");
       void work(()=>api("hourly-review",{order_id:orderId,period_id:r.id,accept:true,note}));
    }}>
      <strong><bdi>{new Date(r.started).toLocaleString(rtl?"ar-AE":"en-GB",{timeZone:"Asia/Dubai",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"})} – {new Date(r.ended).toLocaleTimeString(rtl?"ar-AE":"en-GB",{timeZone:"Asia/Dubai"})}</bdi> · {t("Dubai","دبي")} · {Math.floor((Date.parse(r.ended)-Date.parse(r.started))/1000)} {t("sec","ثانية")}</strong>
      <p>{r.reason==="unavailable"?t("The device signal was unavailable. Were you working on this project?","تعذّر رصد النشاط. هل كنت تعمل على هذا المشروع؟"):r.hint==="possible_research"?t("This may have been project research. Was it for this order?","قد تكون هذه الفترة بحثاً للمشروع. هل كانت لهذا الطلب؟"):t("The browser activity could not be verified. Was it for this order?","تعذّر التحقق من نشاط المتصفح. هل كان لهذا الطلب؟")}</p>
      <label>{t("Work performed · shown to the client if confirmed","العمل المُنفَّذ · يظهر للعميل عند التأكيد")}<input name="work" minLength={3} maxLength={950} required dir="auto"/></label>
      <div className="actions"><button className="small-button" disabled={busy||!open||data.timer?.state==="running"}>{r.billable?t("Confirm billable time","تأكيد الوقت القابل للفوترة"):t("Record as nonbillable","سجّل دون فوترة")}</button>
      <button className="small-button" type="button" disabled={busy} onClick={()=>void work(()=>api("hourly-review",{order_id:orderId,period_id:r.id,accept:false}))}>{t("Keep excluded","إبقاء الفترة مستبعدة")}</button></div>
    </form>)}
    <small>{t("Pause the timer to confirm a full interval. For a partial interval, keep it excluded and add the exact working time manually.","أوقف المؤقت لتأكيد فترة كاملة. لتسجيل جزء منها، استبعدها وأدخل الوقت الفعلي يدوياً.")}</small>
  </section>}
  {b.findings&&<div><h3>{t("Latest recorded findings","آخر النتائج المسجّلة")}</h3><p className="prose-text" dir="auto">{b.findings}</p></div>}
  {data.summaries.length>0&&<p className="micro">{t("Saved time updates","تحديثات الوقت المحفوظة")} <bdi>{data.summaries.map(s=>s.threshold+"%").join(" · ")}</bdi>{t(". Open project history for their recorded findings.",". افتح سجل المشروع للاطلاع على النتائج المسجّلة في كل تحديث.")}</p>}
  <h3>{t("Time ledger","سجل ساعات العمل")}</h3>{!data.entries.length?<p>{t("No time has been recorded.","لم يُسجّل أي وقت عمل بعد.")}</p>:<div className="hourly-ledger"><table><thead><tr>
   <th scope="col">{t("Work interval","فترة العمل")}</th><th scope="col">{t("Time","المدة")}</th><th scope="col">{t("Type","النوع")}</th><th scope="col">{t("Note","الملاحظة")}</th>
  </tr></thead><tbody>{data.entries.map(entry=><tr key={entry.id}>
   <td data-label={t("Work interval","فترة العمل")}><bdi>{timestamp(entry.started_at)}</bdi><br/><bdi>{timestamp(entry.ended_at)}</bdi></td><td data-label={t("Time","المدة")}>{hours(entry.seconds)}</td>
   <td data-label={t("Type","النوع")}>{entry.billable?t("Billable","قابل للفوترة"):t("Nonbillable","غير قابل للفوترة")} · {hourlyEntryKind(entry.kind,rtl)}</td>
   <td data-label={t("Note","الملاحظة")}><bdi>{entry.note}</bdi>{canAdjust&&entry.kind!=="credit"&&!data.entries.some(r=>r.reverses_id===entry.id)&&<button className="small-button" type="button" disabled={busy} onClick={()=>{const note=window.prompt(t("Explain the credit for this complete entry","اذكر سبب إعادة ساعات هذا القيد بالكامل إلى الرصيد"));if(note)void work(()=>change({action:"credit",entry_id:entry.id,note}))}}>{t("Credit entry","إعادة الساعات إلى الرصيد")}</button>}</td>
  </tr>)}</tbody></table></div>}
  {canAdjust&&<details><summary>{t("Close and reconcile unused time","إغلاق التسجيل وتسوية الساعات غير المستخدمة")}</summary><form className="stack-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void work(()=>change({action:"close",note:f.get("note")}));}}>
   <p>{t(`Unconsumed prepaid value is ${amount(unused)}. Record the agreed handling and any externally verified refund reference. This action closes time tracking and records your note.`,`قيمة الساعات المدفوعة وغير المستخدمة هي ${amount(unused)}. سجّل ما تم الاتفاق عليه وكيفية التسوية وأي رقم مرجعي لاسترداد تم التحقق منه خارجيًا. سيُغلق تسجيل الوقت وتُحفظ ملاحظتك.`)}</p>
   <textarea name="note" dir="auto" required maxLength={2000} aria-label={t("Reconciliation note","ملاحظة التسوية")}/><button className="button" disabled={busy}>{t("Close time block with reconciliation note","إغلاق تسجيل الساعات وحفظ ملاحظة التسوية")}</button>
  </form></details>}
  {b.reconciliation_note&&<p className="prose-text">{t("Reconciliation record","سجل التسوية")} · <bdi>{b.reconciliation_note}</bdi></p>}
 </section>;
}
