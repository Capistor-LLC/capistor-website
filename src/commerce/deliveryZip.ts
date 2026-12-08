import { Zip, ZipPassThrough } from "fflate";
import type { ProjectFile } from "./types.js";

export function archiveName(filename:string, used:Set<string>){
  const clean=filename.normalize("NFC").replace(/[\\/:*?"<>|]/g,"_")
    .replace(/^[. ]+|[. ]+$/g,"").split("").map(c=>c.charCodeAt(0)<32?"_":c).join("") || "file";
  const safe=/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(clean)?"_"+clean:clean;
  const dot=safe.lastIndexOf(".");
  let name=safe;
  for(let n=2;used.has(name.toLowerCase());n++)
    name=dot>0?safe.slice(0,dot)+" ("+n+")"+safe.slice(dot):safe+" ("+n+")";
  used.add(name.toLowerCase());
  return name;
}

// Fetch one fresh, individually authorized download at a time. Never expose a
// persistent bundle URL or allow a partial archive to masquerade as a delivery.
export async function deliveryZip(files:ProjectFile[],get:(file:ProjectFile)=>Promise<ArrayBuffer>){
  if(!files.length)throw Error("No files available");
  if(files.some(file=>file.status!=="approved"||!Number.isSafeInteger(Number(file.size_bytes))||
    Number(file.size_bytes)<=0||Number(file.size_bytes)>25*1024*1024||!/^[a-f0-9]{64}$/.test(file.sha256)))
    throw Error("File unavailable");
  const chunks:BlobPart[]=[];
  const seen=new Set<string>();
  let finished=false;
  const zip=new Zip((err,chunk,final)=>{
    if(err)throw err;
    chunks.push(new Blob([chunk as Uint8Array<ArrayBuffer>]));
    finished=final;
  });
  try{
    for(const file of files){
      const data=await get(file);
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
      if(data.byteLength!==Number(file.size_bytes)||digest!==file.sha256)throw Error("Download verification failed");
      const entry=new ZipPassThrough(archiveName(file.filename,seen));
      zip.add(entry);entry.push(new Uint8Array(data),true);
    }
    zip.end();
    if(!finished)throw Error("Incomplete archive");
    return new Blob(chunks,{type:"application/zip"});
  }catch(e){zip.terminate();throw e;}
}
