import { StrictMode, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Router, UNSAFE_createBrowserHistory as createBrowserHistory } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import {LocaleContext, identity, languageOf, localizedPath, preferredLanguage, translate, type Language} from './i18n/locale'
import './i18n/language.css'

const snapshot=document.getElementById('public-catalog')?.textContent;
const content=snapshot?JSON.parse(snapshot):{};
const key="capistor-language";
function remember(lang:Language){
  try { localStorage.setItem(key,lang) } catch { /* Explicit routes work without storage. */ }
}
const url=new URL(location.href);
let saved:string|null=null;
try {saved=localStorage.getItem(key)} catch { /* Storage is optional. */ }
const explicit=url.searchParams.get("lang");
const initial=explicit==="ar"||explicit==="en"?explicit:languageOf(url.pathname)==="ar"?"ar":
  preferredLanguage(navigator.languages?.length?navigator.languages:[navigator.language||"en"],saved);
if(explicit==="ar"||explicit==="en"){
  remember(explicit);
  url.searchParams.delete("lang");
}
url.pathname=localizedPath(url.pathname,initial);
if(url.href!==location.href)window.history.replaceState(window.history.state,"",url);
// One history and one React tree keep forms and in-progress uploads mounted on language changes.
const history=createBrowserHistory({v5Compat:true});
let arabic:typeof identity|undefined;
async function load(lang:Language){
 if(lang==="ar"&&!arabic)arabic=translate((await import("./i18n/ar.json")).default);
}
function apply(lang:Language){
 document.documentElement.lang=lang;
 document.documentElement.dir=lang==="ar"?"rtl":"ltr";
}
function BrowserApp(){
 const [state,setState]=useState(()=>({location:history.location,action:history.action}));
 useLayoutEffect(()=>history.listen(update=>{
   const lang=languageOf(update.location.pathname);
   const commit=()=>{
     if(history.location.key!==update.location.key)return;
     apply(lang);
     setState(update);
   };
   if(lang==="ar"&&!arabic)void load(lang).then(commit).catch(()=>window.location.reload());
   else commit();
 }),[]);
 const lang=languageOf(state.location.pathname);
 async function switchTo(next:Language){
   try{await load(next)}catch{window.location.assign(localizedPath(location.pathname,next)+location.search+location.hash);return}
   remember(next);
   history.replace({pathname:localizedPath(location.pathname,next),search:location.search,hash:location.hash},history.location.state);
 }
 return <Router basename={lang==="ar"?"/ar":"/"} location={state.location} navigationType={state.action} navigator={history}>
   <LocaleContext.Provider value={{lang,t:lang==="ar"&&arabic?arabic:identity,switchTo}}>
     <App content={content} />
   </LocaleContext.Provider>
 </Router>
}
function start(){
 apply(initial);
 createRoot(document.getElementById('root')!).render(<StrictMode><BrowserApp/></StrictMode>);
}
if(initial==="ar") void load(initial).then(start).catch(()=>{
  // Leave the prerendered document available if a cached chunk has expired.
  if(!document.getElementById("root")?.textContent) location.replace(localizedPath(location.pathname,"en")+"?lang=en");
});
else start();
