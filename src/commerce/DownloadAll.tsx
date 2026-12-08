import {useState} from "react";
import {useLocale} from "../i18n/locale";
import type {ProjectFile} from "./types";
import {api} from "./api";

export default function DownloadAll({files,reference}:{files:ProjectFile[];reference:string}){
  const {lang}=useLocale(),ar=lang==="ar";
  const [progress,setProgress]=useState(0),[failed,setFailed]=useState(false);
  async function download(){
    if(progress)return;
    setFailed(false);setProgress(1);
    try{
      const {deliveryZip}=await import("./deliveryZip");
      let n=0;
      const archive=await deliveryZip(files,async file=>{
        setProgress(++n);
        const {url}=await api<{url:string}>("download",{file_id:file.id});
        const res=await fetch(url,{credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer"});
        if(!res.ok)throw Error("File unavailable");
        return res.arrayBuffer();
      });
      const a=document.createElement("a");
      a.href=URL.createObjectURL(archive);
      a.download=reference+"-delivery.zip";
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    }catch{setFailed(true);}
    finally{setProgress(0);}
  }
  if(!files.length)return null;
  return <div className="qc-zip">
    <button className="button" type="button" aria-live="polite" disabled={!!progress} onClick={()=>void download()}>
      {progress?(ar?"جارٍ التحقق من الملفات":"Verifying files")+" "+progress+" / "+files.length:
        (ar?"تنزيل كل الملفات بصيغة ZIP":"Download all files (.zip)")+" · "+(files.reduce((n,f)=>n+Number(f.size_bytes),0)/1048576).toFixed(1)+" MB"}
    </button>
    {failed&&<p role="alert">{ar?"تعذّر التحقق من جميع الملفات. أعد المحاولة أو نزّل الملفات بشكل منفرد.":"We couldn’t verify the full delivery. Retry or download the files individually."}</p>}
  </div>;
}
