import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useLocation } from "react-router-dom";
import type { Guide } from "./guideSchema";
import { useLocale } from "../i18n/locale";
import LanguageSwitch from "../i18n/Switch";
import { useAuth } from "../lib/useAuth";
import "./delivery-guide.css";



export default function DeliveryGuide() {
  const {lang} = useLocale();
  const {user} = useAuth();
  const {hash} = useLocation();
  const ar = lang === "ar";
  const t = (en: string, arabic: string) => ar ? arabic : en;
  const [state, setState] = useState<{hash:string; guide?:Guide; failed?:boolean}>();
  const [side,setSide] = useState(0);
  const [attempt,setAttempt] = useState(0);
  const [portal,setPortal] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setState(undefined);
    setPortal(false);
    setSide(0);
    async function load() {
      if (!/^#[A-Za-z0-9_-]{43}$/.test(hash)) throw Error();
      const response = await fetch("/api/commerce?action=delivery-guide", {
        method: "POST", body: hash.slice(1), cache:"no-store", credentials:"omit",
        referrerPolicy:"no-referrer", signal:abort.signal,
      });
      if (!response.ok) throw Error();
      const guide:Guide = await response.json();
      if (!abort.signal.aborted) setState({hash,guide});
    }
    void load().catch(() => { if (!abort.signal.aborted) setState({hash,failed:true}); });
    return () => abort.abort();
  },[hash,attempt]);
  const g = state?.hash === hash ? state.guide : undefined;
  const fiverr = g?.channel === "fiverr";
  const direct = portal || !fiverr;
  const steps = direct ? [
    [t("Sign in to Capistor","سجّل الدخول إلى كابيستور"),t("Choose Continue with Google or Create an account. If you use email, verify it from your inbox. Use the same address you gave Capistor.","اختر المتابعة باستخدام Google أو أنشئ حسابًا. إذا استخدمت البريد الإلكتروني، أكّد عنوانك من رسالة التفعيل. استخدم العنوان الذي زوّدت به كابيستور.")],
    [t("Select your project","اختر مشروعك"),t("Open My projects and select the matching order. Check its reference, revision and total. If it’s missing, ask us to link it before placing another order.","افتح «مشاريعي» واختر الطلب المطابق. تحقّق من رقم الطلب والإصدار والمبلغ. إذا لم يظهر الطلب، اطلب منا ربطه بحسابك قبل تقديم طلب آخر.")],
    [t("Review and pay","راجع التفاصيل وادفع"),t("For direct orders, open Payment and choose Stripe. Confirm the total on Stripe’s secure checkout page, then return to the order. If confirmation is pending, refresh the status instead of paying again.","للطلبات المباشرة، افتح «الدفع» واختر Stripe. أكّد المبلغ في صفحة الدفع الآمنة ثم ارجع إلى الطلب. إذا كان التأكيد معلّقًا، حدّث الحالة وتجنّب تكرار الدفع.")],
    [t("Download and return anytime","نزّل الملفات وارجع إليها متى شئت"),t("Ready files unlock immediately after payment verification. Reopen the paid order and select Files for fresh download links. Use History for messages and revision notes. Save a local backup too.","تُتاح الملفات الجاهزة فور التحقّق من الدفع. افتح الطلب المدفوع واختر «الملفات» للحصول على روابط جديدة. راجع «السجل» للرسائل وملاحظات الإصدارات، واحتفظ بنسخة احتياطية.")],
  ] : [
    [t("Check the revision","راجع الإصدار"),t("Compare both board views and the file list with your request. If anything looks different, message Shoaib in your Fiverr order before proceeding.","قارن وجهي اللوحة وقائمة الملفات بطلبك. إذا لاحظت اختلافًا، راسل شعيب عبر الطلب في Fiverr قبل المتابعة.")],
    [t("Confirm your order on Fiverr","أكّد طلبك على Fiverr"),t("Open your existing order or the custom offer in your Fiverr inbox. Check the price and scope there. If you’ve already paid, skip this step.","افتح طلبك الحالي أو العرض المخصّص في رسائل Fiverr. راجع السعر ونطاق العمل هناك. إذا دفعت مسبقًا، تجاوز هذه الخطوة.")],
    [t("Collect your files","استلم ملفاتك"),t("Once payment is confirmed and Shoaib posts the delivery, open the order on Fiverr and download the attachments. Save a backup of this revision before making edits.","بعد تأكيد الدفع وتسليم شعيب للعمل، افتح الطلب على Fiverr ونزّل المرفقات. احتفظ بنسخة من هذا الإصدار قبل التعديل.")],
    [t("Keep revisions together","احتفظ بالتعديلات في مكان واحد"),t("For changes, reply in the same order with the revision number, the filename and what you’d like adjusted. That keeps the conversation with the right board.","للتعديلات، أرسل في الطلب نفسه رقم الإصدار واسم الملف والتغيير المطلوب حتى تبقى المحادثة مرتبطة باللوحة الصحيحة.")],
  ];
  const recipient = g && <bdi dir="ltr">{g.recipient}</bdi>;
  return <div className="commerce dg">
    <Helmet><title>{t("Project guide","دليل المشروع")} — Capistor</title><meta name="robots" content="noindex,nofollow,noarchive"/><meta name="referrer" content="no-referrer"/></Helmet>
    <header className="dg-head">
      <Link to="/" className="wordmark" aria-label="Capistor"><svg width="29" height="29" viewBox="0 0 28 28" fill="none" aria-hidden="true"><path d="M4 9h8v10H4M24 9h-8v10h8M14 2v5m0 14v5" stroke="currentColor" strokeWidth="2.5"/></svg>capistor</Link>
      <LanguageSwitch/>
    </header>
    <main className="dg-page">
      {!g ? <section className="dg-empty" role="status">{state?.failed && state.hash===hash ? <>
        <h1>{t("We couldn’t open this guide.","تعذّر فتح الدليل.")}</h1>
        <p>{t("Open the complete link from Shoaib, including everything after the # symbol. If that doesn’t work, request a fresh link in your order.","افتح الرابط الكامل من شعيب بما فيه الجزء الذي يلي الرمز #. إن استمرت المشكلة، اطلب رابطًا جديدًا عبر طلبك.")}</p>
        <button className="button" onClick={()=>setAttempt(a=>a+1)}>{t("Try again","أعد المحاولة")}</button>
      </> : t("Opening your project guide…","جارٍ فتح دليل مشروعك…")}</section> : <>
      <section className="dg-cover">
        <div className="dg-copy">
          <p className="dg-tag">{t("PREPARED FOR","أُعدّ خصيصًا لـ")} {recipient}</p>
          <h1>{ar ? g.titleAr : g.title}<br/><span>{t("Revision","الإصدار")} {g.revision}</span></h1>
          <p>{ar ? g.descriptionAr : g.description}</p>
          <div className="dg-cost"><div><small>{t("Project price","سعر المشروع")}</small><strong dir="ltr">${g.priceUsd} USD</strong></div>
          <div><small>{t("Order channel","منصّة الطلب")}</small><strong>{fiverr?"Fiverr":"Capistor"}</strong></div></div>
          <button className="button secondary" onClick={()=>document.getElementById("dg-steps")?.focus()}>{t("See the next steps","اطّلع على الخطوات")} <span aria-hidden="true">↓</span></button>
        </div>
        <figure>
          <img src={"data:image/jpeg;base64,"+g.renders[side]} width="980" height="800" alt={side===0?t("Underside of the PCB, 3D render","عرض ثلاثي الأبعاد للوجه السفلي للوحة"):t("Top of the PCB, 3D render","عرض ثلاثي الأبعاد للوجه العلوي للوحة")}/>
          <figcaption>{g.renders.map((_,i)=><button key={i} aria-pressed={side===i} onClick={()=>setSide(i)}>{i===0?t("Underside","الوجه السفلي"):t("Top view","الوجه العلوي")}</button>)}</figcaption>
        </figure>
      </section>
      <div className="dg-grid">
        <section id="dg-steps" tabIndex={-1}>
          <h2>{t("Your next steps","الخطوات التالية")}</h2>
          {fiverr && <div className="dg-toggle">
            <button aria-pressed={!portal} onClick={()=>setPortal(false)}>{t("This order","هذا الطلب")}</button>
            <button aria-pressed={portal} onClick={()=>setPortal(true)}>{t("How the portal works","كيف تعمل البوابة")}</button>
          </div>}
          <p className="dg-note">{fiverr ? (portal ?
            t("The portal keeps files, messages and revisions together for direct Capistor orders. Your Fiverr order stays on Fiverr and won’t appear here automatically.","تجمع البوابة ملفات طلبات كابيستور المباشرة ورسائلها وإصداراتها. يبقى طلبك على Fiverr ولن يظهر هنا تلقائيًا.") :
            t("This guide is a preview. Your order, payment and delivery stay on Fiverr. No second payment or Capistor account is required.","هذا الدليل للمعاينة. يبقى الطلب والدفع والتسليم على Fiverr. لا حاجة إلى دفعة أخرى أو حساب في كابيستور.")) :
            t("Your project files, messages and revisions stay together in one workspace.","ستجد ملفات المشروع ورسائله وإصداراته في مساحة عمل واحدة.")}</p>
          <ol>{steps.map(([title,body],i)=><li key={title}><span>{i+1}</span><div><h3>{title}</h3><p>{body}</p></div></li>)}</ol>
          {direct ? <Link className="button" to={user?"/portal":"/login?next=%2Fportal"}>{user?t("Open my projects","افتح مشاريعي"):t("Sign in or create an account","سجّل الدخول أو أنشئ حسابًا")}</Link> :
          <a className="button" rel="noreferrer" target="_blank" href="https://www.fiverr.com/">{t("Open Fiverr","افتح Fiverr")} ↗</a>}
        </section>
        <aside>
          <div className="dg-list">
            <h2>{t("What’s included","محتويات التسليم")}</h2>
            <p>{t("File names only. Downloads are private.","أسماء الملفات فقط. التنزيلات خاصة.")}</p>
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
