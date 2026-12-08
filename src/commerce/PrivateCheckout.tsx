import {useEffect, useState, type FormEvent} from "react";
import {Link,useNavigate,useParams} from "react-router-dom";
import {api} from "./api";
import {useLocale} from "../i18n/locale";
import {useAuth} from "../lib/useAuth";
import {money} from "./types";
import {Notice} from "./Shell";
import "./delivery-guide.css";
type Review={amount:number;title:string;license:string;version:string;files:string[]};

export default function PrivateCheckout(){
  const {lang}=useLocale(),{user}=useAuth(),{item}=useParams(),navigate=useNavigate();
  const t=(en:string,ar:string)=>lang==="ar"?ar:en;
  const [review,setReview]=useState<Review>(),[busy,setBusy]=useState(false),[error,setError]=useState("");
  useEffect(()=>{
    let live=true;
    api<Review|{order:string}>("release-review",{item}).then(r=>{
      if(!live)return;
      if("order" in r)navigate("/portal/orders/"+r.order,{replace:true});
      else setReview(r);
    }).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[item,navigate]);
  async function confirm(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!review||busy)return;
    const data=new FormData(e.currentTarget);
    setBusy(true);setError("");
    let order="";
    try{
      const r=await api<{order:string}>("release-order",{item,version:review.version,name:data.get("name"),address:data.get("address"),company:data.get("company"),phone:String(data.get("phone")).replace(/[\s()-]/g,""),confirmed:data.has("confirmed")});
      order=r.order;
      const checkout=await api<{url:string}>("payment",{order_id:order,provider:"stripe"});
      window.location.assign(checkout.url);
    }catch(e){
      if(order)navigate("/portal/orders/"+order+"?tab=payment",{replace:true});
      else setError((e as Error).message);
      setBusy(false);
    }
  }
  return <main className="page-wrap release-page">
    <p className="eyebrow">{t("Private delivery","تسليم خاص")}</p>
    <h1>{t("Confirm your order","تأكيد طلبك")}</h1>
    {error&&<Notice error>{error}</Notice>}
    {!review&&!error&&<p>{t("Checking your invitation…","جارٍ التحقّق من الدعوة…")}</p>}
    {review&&<div className="release-columns">
      <form className="stack-form" onSubmit={confirm}>
        <p>{t("This project will be linked to","سيُربط المشروع بحساب")} <strong dir="ltr">{user?.email}</strong></p>
        <label>{t("Full name","الاسم الكامل")}<input name="name" required autoComplete="name" maxLength={150} defaultValue={user?.user_metadata?.full_name||""}/></label>
        <label>{t("Company (optional)","الشركة (اختياري)")}<input name="company" autoComplete="organization" maxLength={200}/></label>
        <label>{t("Phone with country code","رقم الهاتف مع مفتاح الدولة")}<input type="tel" name="phone" dir="ltr" required autoComplete="tel" placeholder="+971 50 123 4567" maxLength={28}/></label>
        <label>{t("Billing address","عنوان الفوترة")}<input name="address" required autoComplete="street-address" maxLength={500}/></label>
        <label className="checkbox"><input required type="checkbox" name="confirmed"/><span>{t("I confirm this is the revision I requested and accept the project ownership terms, ","أؤكد أن هذا الإصدار هو المطلوب وأوافق على شروط ملكية المشروع و")}<Link target="_blank" to="/legal/terms">{t("terms","الشروط")}</Link> · <Link target="_blank" to="/legal/privacy">{t("privacy policy","الخصوصية")}</Link> · <Link target="_blank" to="/legal/refunds">{t("refund policy","سياسة الاسترداد")}</Link>.</span></label>
        <button className="button" disabled={busy}>{busy?t("Opening checkout…","جارٍ فتح الدفع…"):t("Continue to Stripe","المتابعة إلى Stripe")+" · "+money(review.amount,"USD")}</button>
      </form>
      <aside className="panel"><h2>{review.title}</h2><p className="big-price" dir="ltr">{money(review.amount,"USD")} USD</p>
        <p>{t("Available in Files after payment verification","تظهر في قسم الملفات بعد التحقق من الدفع")}</p>
        <ul dir="ltr">{review.files.map(f=><li key={f}>{f}</li>)}</ul>
        <p>{t("Project ownership","ملكية المشروع")}</p><p className="micro" dir="auto">{review.license}</p>
      </aside>
    </div>}
  </main>;
}
