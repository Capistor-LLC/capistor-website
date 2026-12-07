import { useLocation } from "react-router-dom";
import { useLocale, localizedPath } from "./locale";
export default function LanguageSwitch(){
 const {lang,switchTo}=useLocale();
 const next=lang==="ar"?"en":"ar";
 const {pathname,search,hash}=useLocation();
 // Keep authentication tokens out of links and the clipboard.
 const safe=new URLSearchParams(search);
 for(const key of ["code","token","token_hash","access_token","refresh_token","error_description","error"])safe.delete(key);
 safe.set("lang",next);
 const href=localizedPath(pathname,next)+(safe.size?"?"+safe.toString():"")+(hash.includes("=")?"":hash);
 return <a className="language-switch" href={href} lang={next} hrefLang={next} dir={next==="ar"?"rtl":"ltr"}
   aria-label={next==="ar"?"العربية":"English"}
   onClick={e=>{if(switchTo&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&e.button===0){e.preventDefault();switchTo(next)}}}>
   <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.3" ry="9.5"/><path d="M2.5 12h19"/></svg>
   {next==="ar"?"العربية":"English"}
 </a>
}
