import {useEffect,useRef,useState} from "react";
import * as T from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {api} from "./api";
import {useLocale} from "../i18n/locale";
import type {PartScene} from "./partsModel";

export default function ProjectSimulation({orderId}:{orderId:string}){
  const ar=useLocale().lang==="ar",t=(en:string,a:string)=>ar?a:en;
  const canvas=useRef<HTMLCanvasElement>(null);
  const control=useRef<{play:()=>void;home:()=>void;seek:(n:number)=>void}>();
  const [status,set]=useState("loading"),[step,stage]=useState(0);
  const captions=[t("Load a tagged item","وضع القطعة المزوّدة ببطاقة"),t("Move to the reader","نقل القطعة إلى القارئ"),t("Match RFID and camera classification","مطابقة البطاقة وتصنيف الكاميرا"),t("Place the item in the suggested bin by hand","وضع القطعة يدويًا في الخانة المقترحة"),t("Confirm stock and scan out when needed","تأكيد المخزون ومسح البطاقة عند الإخراج")];
  useEffect(()=>{
    const el=canvas.current!;
    let closed=false,dispose=()=>{};
    void api<PartScene>("project-parts",{order_id:orderId,action:"scene"}).then(({objects,path})=>{
      if(closed)return;
      if(!objects.length||objects.length>700||path.length<2)throw Error();
      const renderer=new T.WebGLRenderer({canvas:el,antialias:true,alpha:true,powerPreference:"low-power"});
      const scene=new T.Scene(),moving=new T.Group(),solid=new T.Group();
      const box=new T.BoxGeometry(1,1,1),cylinder=new T.CylinderGeometry(.5,.5,1,20);
      cylinder.rotateX(Math.PI/2);
      const mats=new Map<string,T.MeshStandardMaterial>();
      for(const obj of objects){
        if(!mats.has(obj.color))mats.set(obj.color,new T.MeshStandardMaterial({color:obj.color,roughness:.78,metalness:.04}));
        const m=new T.Mesh(obj.kind==="box"?box:cylinder,mats.get(obj.color));
        m.scale.fromArray(obj.s);m.position.fromArray(obj.p);m.rotation.set(obj.rot[0],obj.rot[1],obj.rot[2],"ZYX");
        (obj.moving?moving:solid).add(m);
      }
      scene.add(solid,moving,new T.HemisphereLight(0xffffff,0xd5e3f3,2.05));
      const sun=new T.DirectionalLight(0xfff5ea,2.1);sun.position.set(3,-5,8);scene.add(sun);
      const bounds=new T.Box3().setFromObject(solid),mid=bounds.getCenter(new T.Vector3()),r=bounds.getSize(new T.Vector3()).length()/2;
      const camera=new T.PerspectiveCamera(33,1,r*.015,r*30);camera.up.set(0,0,1);
      const orbit=new OrbitControls(camera,el);orbit.minDistance=.42*r;orbit.maxDistance=12*r;orbit.enablePan=false;
      const draw=()=>renderer.render(scene,camera);
      const home=()=>{orbit.target.copy(mid);camera.position.set(.64,-1.6,1.08).normalize().multiplyScalar(3.2*r/Math.min(1,camera.aspect)).add(mid);orbit.update();draw();};
      const resize=()=>{const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();home();};
      const observer=new ResizeObserver(resize);observer.observe(el);orbit.addEventListener("change",draw);
      let frame=0,elapsed=0,last=0,playing=false,visible=true;
      const end=path[path.length-1].at;
      const update=()=>{
        const n=path.findIndex(v=>v.at>elapsed);
        const a=path[n<0?path.length-1:Math.max(0,n-1)],b=n<0?a:path[n];
        moving.position.fromArray(a.p).lerp(new T.Vector3().fromArray(b.p),(elapsed-a.at)/Math.max(1,b.at-a.at));
        stage(a.stage);draw();
      };
      const tick=(ts:number)=>{
        if(!playing||closed)return;
        if(last===0||ts-last>=40){if(last)elapsed=Math.min(end,elapsed+Math.min(ts-last,100));last=ts;update();}
        if(elapsed>=end){playing=false;set("ended");return;}
        frame=requestAnimationFrame(tick);
      };
      const pause=()=>{cancelAnimationFrame(frame);playing=false;last=0;set("ready");};
      const view=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(!visible)pause();});view.observe(el);
      const suspend=()=>{if(document.hidden)pause();};document.addEventListener("visibilitychange",suspend);
      control.current={home,play:()=>{if(playing){pause();return;}if(!visible)return;if(elapsed>=end)elapsed=0;playing=true;set("playing");frame=requestAnimationFrame(tick);},
        seek:n=>{pause();elapsed=path.find(v=>v.stage===n)?.at||0;update();}};
      resize();update();set("ready");
      dispose=()=>{cancelAnimationFrame(frame);observer.disconnect();view.disconnect();document.removeEventListener("visibilitychange",suspend);orbit.dispose();box.dispose();cylinder.dispose();mats.forEach(m=>m.dispose());renderer.dispose();};
    }).catch(()=>{if(!closed)set("failed");});
    return ()=>{closed=true;control.current=undefined;dispose();};
  },[orderId]);
  return <div className="project-sim">
    {status==="failed"?<p>{t("The 3D view needs WebGL. The sequence below describes the concept.","يتطلب العرض ثلاثي الأبعاد دعم WebGL. تشرح الخطوات التالية الفكرة.")}</p>:<>
      <canvas ref={canvas} aria-label={t("Interactive concept model","نموذج تفاعلي")}/>
      <div className="actions"><button className="button" disabled={status==="loading"} onClick={()=>control.current?.play()}>{status==="loading"?t("Loading…","جارٍ التحميل"):status==="playing"?t("Pause","إيقاف"):status==="ended"?t("Replay","إعادة"):t("Play simulation","تشغيل المحاكاة")}</button>
      <button className="small-button" onClick={()=>control.current?.home()}>{t("Reset view","إعادة العرض")}</button></div>
      <p className="micro">{t("Drag to rotate. Pinch or scroll to zoom. This is an illustrative simulation. Placement on the shelf is manual.","اسحب للتدوير وقرّب للتكبير. هذه محاكاة توضيحية، ووضع القطعة على الرف يدوي.")}</p></>}
    <ol>{captions.map((c,i)=><li key={i}><button disabled={status==="failed"} aria-current={i===step?"step":undefined} onClick={()=>control.current?.seek(i)}>{c}</button></li>)}</ol>
  </div>;
}
