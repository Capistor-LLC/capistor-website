const key=(slug:string)=>"capistor:brief:"+slug;
export function read(slug:string){
  try{
    const data=JSON.parse(sessionStorage.getItem(key(slug))||"null");
    if(data?.expires>Date.now() && typeof data.text==="string")return data.text as string;
    sessionStorage.removeItem(key(slug));
  }catch{/* Saving is optional. */}
  return "";
}
export function save(slug:string,text:string){
  try{sessionStorage.setItem(key(slug),JSON.stringify({text,expires:Date.now()+3600000}));return true}
  catch{return false}
}
export function clearBrief(slug:string){try{sessionStorage.removeItem(key(slug))}catch{/* no storage */}}
