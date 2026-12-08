import {useState} from "react";
import {Link} from "react-router-dom";
import {useAuth} from "../lib/useAuth";
import {useLocale} from "../i18n/locale";
import {api} from "./api";

export default function CompanyLicence(){
  const {user}=useAuth();
  const ar=useLocale().lang==="ar";
  const t=(en:string,arabic:string)=>ar?arabic:en;
  const [status,set]=useState<"idle"|"checking"|"done"|"failed">("idle");
  async function request(){
    set("checking");
    try{
      const challenge=await api<{nonce:string;expires:number;signature:string}>("licence-challenge",{});
      const encoder=new TextEncoder();
      let proof=-1;
      for(let i=0;i<250000&&proof<0;i+=64){
        const batch=await Promise.all(Array.from({length:64},async(_,n)=>{
          const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(challenge.nonce+"."+(i+n))));
          return bytes[0]===0&&bytes[1]<16?i+n:-1;
        }));
        proof=batch.find(v=>v>=0)??-1;
      }
      if(proof<0)throw Error();
      const {document:encoded}=await api<{document:string}>("company-licence",{...challenge,counter:proof});
      const link=document.createElement("a");
      link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:"application/pdf"}));
      link.download="Capistor-Trade-Licence.pdf";link.click();
      window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      set("done");
    }catch{set("failed");}
  }
  return <section id="trade-licence" style={{scrollMarginTop:"8rem"}}>
    <h3>{t("Trade licence","الرخصة التجارية")}</h3>
    <p>{t("Check our Dubai trade licence before placing an order. Sign in to request the official PDF. Each request is verified and rate limited.","اطّلع على رخصتنا التجارية في دبي قبل الطلب. سجّل الدخول للحصول على النسخة الرسمية. نتحقق من كل طلب ونحدّ عدد مرات التنزيل.")}</p>
    {user?<button type="button" className="small-button" disabled={status==="checking"} onClick={()=>void request()}>{status==="checking"?t("Verifying request…","جارٍ التحقق…"):t("Get trade licence · PDF","تنزيل الرخصة التجارية · PDF")}</button>:
      <Link className="text-link" to="/login?next=%2Fabout%23trade-licence">{t("Sign in to view licence","تسجيل الدخول لعرض الرخصة")}</Link>}
    <p className="micro" role="status">{status==="failed"?t("Couldn’t verify this request. Please try later or contact us.","تعذّر التحقّق. حاول لاحقًا أو تواصل معنا."):status==="done"?t("Your PDF download has started.","بدأ تنزيل ملف الرخصة."):""}</p>
  </section>;
}
