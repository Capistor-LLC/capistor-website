import {createContext, useContext} from "react";

export type Language = "en" | "ar";
export type Dictionary = Record<string,string>;
export type Translate = (source:string)=>string;
export const languageOf = (path:string):Language => /^\/ar(?:\/|$)/.test(path) ? "ar" : "en";
export const unprefix = (path:string) => path.replace(/^\/ar(?=\/|$)/,"") || "/";
export function localizedPath(path:string, lang:Language){
  const base=unprefix(path).replace(/^[/\\]+/,"/");
  return lang==="ar" ? (base==="/" ? "/ar" : "/ar"+base) : base;
}
export function preferredLanguage(languages:readonly string[], saved:string|null):Language {
  if(saved==="ar"||saved==="en")return saved;
  for(const tag of languages){
    const language=tag.split(/[-_]/)[0].toLowerCase();
    if(language==="ar"||language==="en")return language;
  }
  return "en";
}
export function translate(dict:Dictionary):Translate {
  const exact=(s:string)=>Object.prototype.hasOwnProperty.call(dict,s) ? dict[s] : undefined;
  return source=>{
    if(!source || typeof source!=="string")return source;
    const part=(value:string)=>{
      const key=value.trim().replace(/\s+/g," ");
      const found=exact(key);
      if(!found)return value;
      return value.replace(value.trim(),()=>found);
    };
    if(exact(source))return dict[source];
    return source.split("\n").map(line=>{
      const full=part(line);
      if(full!==line)return full;
      if(line.startsWith("• "))return "• "+part(line.slice(2));
      const pieces=line.split(";").map(part);
      return pieces.join(pieces.some(s=>/[\u0600-\u06FF]/.test(s))?"؛":";");
    }).join("\n");
  };
}
export const identity:Translate=s=>s;
export const LocaleContext=createContext<{lang:Language;t:Translate;switchTo?:(lang:Language)=>void}>({lang:"en",t:identity});
export const useLocale=()=>useContext(LocaleContext);
export const useCopy=()=>useLocale().t;
export const localeTag=(lang:Language)=>lang==="ar"?"ar-AE-u-nu-latn":"en-GB";
export function articleCopy(body:string,t:Translate){
 return body.split("\n").map(s=>s.replace(/^(#+ |- )?(.*)$/,(_,prefix,text)=>(prefix||"")+t(text))).join("\n");
}

export const displayLocale=()=>typeof document!=="undefined" && document.documentElement.lang==="ar"?localeTag("ar"):undefined;
