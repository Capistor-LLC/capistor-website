import {PublishedChecks} from "./DeliveryChecks";
import type {CheckReport} from "./checklistModel";
import { useCallback, lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useLocation } from "react-router-dom";
import type { Guide } from "./guideSchema";
import { useLocale } from "../i18n/locale";
import LanguageSwitch from "../i18n/Switch";
import { useAuth } from "../lib/useAuth";
import "./delivery-guide.css";



const AssemblyViewer=lazy(()=>import("./AssemblyViewer"));
type PreviewGuide=Guide & {checks?:CheckReport;preview?:{model:string;step:string}};
export default function DeliveryGuide() {
  const {hash} = useLocation();
  return <GuidePage key={hash} hash={hash}/>;
}
function GuidePage({hash}:{hash:string}) {
  const {lang} = useLocale();
  const {user} = useAuth();
  const ar = lang === "ar";
  const t = (en: string, arabic: string) => ar ? arabic : en;
  const [g, setGuide] = useState<PreviewGuide>();
  const [failed,setFailed]=useState(false);
  const [three,setThree]=useState(true);
  const fallback=useCallback(()=>{setThree(false);setFailed(true);},[]);
  const [side,setSide] = useState(0);
  const [portal,setPortal] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(0);
  const [show,setShow] = useState(false);
  const current = useRef<AbortController>();
  const validLink = /^#[A-Za-z0-9_-]{43}$/.test(hash);
  function lock() {
    current.current?.abort();
    setGuide(undefined);
    setSide(0);setThree(true);setFailed(false);
    setPortal(false);
    setBusy(false);
    setError(0);
    setShow(false);
  }
  function closeGuide() {
    if(g?.release)void fetch("/api/commerce?action=lock-guide&id="+g.release.item,{method:"POST",keepalive:true,referrerPolicy:"no-referrer"}).catch(()=>{});
    lock();
  }
  useEffect(() => {
    window.addEventListener("pagehide", lock);
    return () => {
      current.current?.abort();
      window.removeEventListener("pagehide", lock);
    };
  },[]);
  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !validLink) return;
    const form = event.currentTarget;
    const password = new FormData(form).get("password");
    const abort = new AbortController();
    current.current = abort;
    setBusy(true);
    setError(0);
    try {
      const response = await fetch("/api/commerce?action=delivery-guide", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({token:hash.slice(1),password}), cache:"no-store",
        credentials:"same-origin", referrerPolicy:"no-referrer", signal:abort.signal,
      });
      if (!response.ok) {
        if (!abort.signal.aborted) setError(response.status);
        return;
      }
      const guide:Guide = await response.json();
      if (!abort.signal.aborted) {
        form.reset();
        setGuide(guide);
      }
    } catch {
      if (!abort.signal.aborted) setError(503);
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  const fiverr = g?.channel === "fiverr";
  const direct = portal || !fiverr;
  const welcome = g?.channel === "direct" ? g.welcome?.[ar ? "ar" : "en"] : undefined;
  const steps = welcome?.steps ?? (direct ? [
    [t("Sign in to Capistor","سجّل الدخول إلى كابيستور"),t("Choose Continue with Google or Create an account. If you use email, verify it from your inbox. Use the same address you gave Capistor.","اختر المتابعة باستخدام Google أو أنشئ حسابًا. إذا استخدمت البريد الإلكتروني، أكّد عنوانك من رسالة التفعيل. استخدم العنوان الذي زوّدت به كابيستور.")],
    [t("Select your project","اختر مشروعك"),t("Open My projects and select the matching order. Check its reference, revision and total. If it’s missing, ask us to link it before placing another order.","افتح «مشاريعي» واختر الطلب المطابق. تحقّق من رقم الطلب والإصدار والمبلغ. إذا لم يظهر الطلب، اطلب منا ربطه بحسابك قبل تقديم طلب آخر.")],
    [t("Review and pay","راجع التفاصيل وادفع"),t("For direct orders, open Payment and choose Stripe. Confirm the total on Stripe’s secure checkout page, then return to the order. If confirmation is pending, refresh the status instead of paying again.","للطلبات المباشرة، افتح «الدفع» واختر Stripe. أكّد المبلغ في صفحة الدفع الآمنة ثم ارجع إلى الطلب. إذا كان التأكيد معلّقًا، حدّث الحالة وتجنّب تكرار الدفع.")],
    [t("Download and return anytime","نزّل الملفات وارجع إليها متى شئت"),t("Ready files unlock immediately after payment verification. Reopen the paid order and select Files for fresh download links. Use History for messages and revision notes. Save a local backup too.","تُتاح الملفات الجاهزة فور التحقّق من الدفع. افتح الطلب المدفوع واختر «الملفات» للحصول على روابط جديدة. راجع «السجل» للرسائل وملاحظات الإصدارات، واحتفظ بنسخة احتياطية.")],
  ] : [
    [t("Check the revision","راجع الإصدار"),t("Compare both board views and the file list with your request. If anything looks different, message Shoaib in your Fiverr order before proceeding.","قارن وجهي اللوحة وقائمة الملفات بطلبك. إذا لاحظت اختلافًا، راسل شعيب عبر الطلب في Fiverr قبل المتابعة.")],
    [t("Confirm your order on Fiverr","أكّد طلبك على Fiverr"),t("Open your existing order or the custom offer in your Fiverr inbox. Check the price and scope there. If you’ve already paid, skip this step.","افتح طلبك الحالي أو العرض المخصّص في رسائل Fiverr. راجع السعر ونطاق العمل هناك. إذا دفعت مسبقًا، تجاوز هذه الخطوة.")],
    [t("Collect your files","استلم ملفاتك"),t("Once payment is confirmed and Shoaib posts the delivery, open the order on Fiverr and download the attachments. Save a backup of this revision before making edits.","بعد تأكيد الدفع وتسليم شعيب للعمل، افتح الطلب على Fiverr ونزّل المرفقات. احتفظ بنسخة من هذا الإصدار قبل التعديل.")],
    [t("Keep revisions together","احتفظ بالتعديلات في مكان واحد"),t("For changes, reply in the same order with the revision number, the filename and what you’d like adjusted. That keeps the conversation with the right board.","للتعديلات، أرسل في الطلب نفسه رقم الإصدار واسم الملف والتغيير المطلوب حتى تبقى المحادثة مرتبطة باللوحة الصحيحة.")],
  ]);
  const recipient = g && <bdi dir="ltr">{g.recipient}</bdi>;
  const next = g?.release ? "/portal/review/"+g.release.item : "/portal";
  const login = "/login?next="+encodeURIComponent(next);
  const account = <Link className="button" to={user ? next : login+"&mode=signup"}>
    {user ? (g?.release?t("Review my order","مراجعة طلبي"):t("Open my projects","افتح مشاريعي")) : t("Create my Capistor account","أنشئ حسابي في كابيستور")} <span aria-hidden="true">→</span>
  </Link>;
  return <div className="commerce dg">
    <Helmet><title>{t("Project guide","دليل المشروع")} — Capistor</title><meta name="robots" content="noindex,nofollow,noarchive"/><meta name="referrer" content="no-referrer"/></Helmet>
    <header className="dg-head">
      <Link to="/" className="wordmark" aria-label="Capistor"><svg width="29" height="29" viewBox="0 0 28 28" fill="none" aria-hidden="true"><path d="M4 9h8v10H4M24 9h-8v10h8M14 2v5m0 14v5" stroke="currentColor" strokeWidth="2.5"/></svg>capistor</Link>
      {g && <button className="dg-lock" onClick={closeGuide}>{t("Lock guide","قفل الدليل")}</button>}
      <LanguageSwitch/>
    </header>
    <main className="dg-page">
      {!g ? <section className="dg-gate">
        <div className="dg-gate-icon">
          <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v3"/>
          </svg>
        </div>
        <h1>{t("Private project guide","دليل مشروع خاص")}</h1>
        {validLink ? <>
          <p>{t("Enter the password Shoaib shared with you to view the project preview and next steps.","أدخل كلمة المرور التي أرسلها لك شعيب لمعاينة المشروع والاطّلاع على الخطوات التالية.")}</p>
          <form onSubmit={unlock}>
            <label htmlFor="guide-password">{t("Guide password","كلمة مرور الدليل")}</label>
            <div className="dg-pass">
              <input id="guide-password" name="password" type={show?"text":"password"} dir="ltr" required maxLength={80} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={error===403} aria-describedby={error?"guide-error":undefined}/>
              <button type="button" aria-controls="guide-password" onClick={()=>setShow(!show)}>{show?t("Hide","إخفاء"):t("Show","إظهار")}</button>
            </div>
            {error!==0 && <p role="alert" id="guide-error">{error===429?t("Too many attempts. Please try again in five minutes.","محاولات كثيرة. أعد المحاولة بعد خمس دقائق."):error===403||error===404?t("Check the password and the full link, then try again.","تحقّق من كلمة المرور والرابط الكامل ثم أعد المحاولة."):t("We couldn’t open the guide. Please try again.","تعذّر فتح الدليل. أعد المحاولة.")}</p>}
            <button className="button" disabled={busy}>{busy?t("Unlocking…","جارٍ الفتح…"):t("Unlock guide","افتح الدليل")}</button>
          </form>
          <p className="dg-help">{t("Missing the password? Ask Shoaib in your order conversation.","لم تصلك كلمة المرور؟ اطلبها من شعيب عبر محادثة الطلب.")}</p>
        </> : <p>{t("Open the full link from Shoaib, including the part after the # symbol.","افتح رابط شعيب الكامل بما فيه الجزء الذي يلي الرمز #.")}</p>}
      </section> : <>
      <section className="dg-cover">
        <div className="dg-copy">
          <p className="dg-tag">{t("PREPARED FOR","أُعدّ خصيصًا لـ")} {recipient}</p>
          <h1>{ar ? g.titleAr : g.title}<br/><span>{t("Revision","الإصدار")} {g.revision}</span></h1>
          <p>{ar ? g.descriptionAr : g.description}</p>
          <div className="dg-cost"><div><small>{t("Project price","سعر المشروع")}</small><strong dir="ltr">${g.priceUsd} USD</strong></div>
          <div><small>{t("Order channel","منصّة الطلب")}</small><strong>{fiverr?"Fiverr":"Capistor"}</strong></div></div>
          <button className="button secondary" onClick={()=>document.getElementById(welcome ? "dg-letter" : "dg-steps")?.focus()}>{welcome ? t("A note from Shoaib","رسالة من شعيب") : t("See the next steps","اطّلع على الخطوات")} <span aria-hidden="true">↓</span></button>
        </div>
        <figure className={g.preview?"cad-box":""}>
          {g.preview && three ? <Suspense fallback={<p>{t("Loading viewer…","جارٍ التحميل…")}</p>}>
            <AssemblyViewer url={g.preview.model} ar={ar} fallback={fallback}/>
          </Suspense> : <div className="cad-image"><img src={"data:image/jpeg;base64,"+g.renders[side]} width="980" height="800" alt={side===0?t("Underside of the PCB","الوجه السفلي للوحة"):t("Top of the PCB","الوجه العلوي للوحة")}/></div>}
          <figcaption>
            {g.preview&&<button aria-pressed={three} onClick={()=>{setFailed(false);setThree(true);}}>{t("3D view","ثلاثي الأبعاد")}</button>}
            {g.renders.map((_,i)=><button key={i} aria-pressed={(!g.preview||!three)&&side===i} onClick={()=>{setThree(false);setSide(i);}}>{i===0?t("Underside","الوجه السفلي"):t("Top view","الوجه العلوي")}</button>)}
            {g.preview&&<a href={g.preview.step} rel="noreferrer" download>{t("Download STEP ↓","تنزيل STEP ↓")}</a>}
          </figcaption>
          {g.preview&&<p className="cad-hint">{failed?t("3D unavailable. Use the images or download STEP.","العرض الثلاثي غير متاح. راجع الصور أو نزّل STEP."):t("Measurements are approximate. Verify exact dimensions in the STEP file.","القياسات تقريبية. تحقّق من الأبعاد الدقيقة في ملف STEP.")}</p>}
        </figure>
      </section>
      {welcome && <section className="dg-letter" id="dg-letter" tabIndex={-1}>
        <div>
          <h2>{t("Hi","مرحبًا")} {recipient}{t(",","،")}</h2>
          {welcome.paragraphs.map(text=><p key={text}>{text}</p>)}
          <strong>{t("Shoaib Mustafa","شعيب مصطفى")}</strong>

        </div>
        <div className="dg-actions">
          {account}
          {!user && <Link to={login}>{t("Already registered? Sign in","لديك حساب؟ سجّل الدخول")}</Link>}
        </div>
      </section>}
      <div className="dg-grid">
        <section id="dg-steps" tabIndex={-1}>
          <h2>{t("Your next steps","الخطوات التالية")}</h2>
          {fiverr && <div className="dg-toggle">
            <button aria-pressed={!portal} onClick={()=>setPortal(false)}>{t("This order","هذا الطلب")}</button>
            <button aria-pressed={portal} onClick={()=>setPortal(true)}>{t("How the portal works","كيف تعمل البوابة")}</button>
          </div>}
          {!welcome && <p className="dg-note">{fiverr ? (portal ?
            t("The portal keeps files, messages and revisions together for direct Capistor orders. Your Fiverr order stays on Fiverr and won’t appear here automatically.","تجمع البوابة ملفات طلبات كابيستور المباشرة ورسائلها وإصداراتها. يبقى طلبك على Fiverr ولن يظهر هنا تلقائيًا.") :
            t("This guide is a preview. Your order, payment and delivery stay on Fiverr. No second payment or Capistor account is required.","هذا الدليل للمعاينة. يبقى الطلب والدفع والتسليم على Fiverr. لا حاجة إلى دفعة أخرى أو حساب في كابيستور.")) :
            t("Your project files, messages and revisions stay together in one workspace.","ستجد ملفات المشروع ورسائله وإصداراته في مساحة عمل واحدة.")}</p>}
          <ol>{steps.map(([title,body],i)=><li key={title}><span>{i+1}</span><div><h3>{title}</h3><p>{body}</p></div></li>)}</ol>
          {direct ? account :
          <a className="button" rel="noreferrer" target="_blank" href="https://www.fiverr.com/">{t("Open Fiverr","افتح Fiverr")} ↗</a>}
        </section>
        <aside>
          <PublishedChecks report={g.checks}/>
          <div className="dg-list">
            <h2>{t("What’s included","محتويات التسليم")}</h2>
            <p>{g.preview?t("STEP is available now. The remaining files unlock after payment.","ملف STEP متاح الآن. تُفتح بقية الملفات بعد الدفع."):t("File names only. Downloads are private.","أسماء الملفات فقط. التنزيلات خاصة.")}</p>
            {g.groups.map(group=><div className="dg-file" key={group.label}>
              <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M5 2.5h9l5 5V21H5z M14 3v5h5 M8 12h8m-8 4h6"/></svg>
              <div><h3>{ar?group.labelAr:group.label}</h3>
                {group.files.slice(0,3).map(f=><code key={f} dir="ltr">{f}</code>)}
                {group.files.length>3&&<details><summary>{t("Show libraries","عرض المكتبات")}</summary>{group.files.slice(3).map(f=><code key={f} dir="ltr">{f}</code>)}</details>}
              </div>
            </div>)}
          </div>
        </aside>
      </div>
      </>}
    </main><footer>{t("Capistor Technologies – FZCO  ·  Dubai, UAE","كابيستور تكنولوجيز – منطقة حرة  ·  دبي، الإمارات")}</footer>
  </div>;
}
