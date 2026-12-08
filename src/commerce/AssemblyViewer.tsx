import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

type Part = {p:number[];n:number[];i:number[];color:string};
type Controls = {reset:()=>void;zoom:(by:number)=>void;clear:()=>void};
export default function AssemblyViewer({url,ar,fallback}:{url:string;ar:boolean;fallback:()=>void}) {
  const t=(en:string,arabic:string)=>ar?arabic:en;
  const canvas=useRef<HTMLCanvasElement>(null);
  const actions=useRef<Controls>();
  const measuring=useRef(false);
  const [measure,setMeasure]=useState(false);
  const [reading,setReading]=useState("");
  const [loaded,setLoaded]=useState(false);
  useEffect(()=>{
    const el=canvas.current!;
    const abort=new AbortController();
    let dispose=()=>{};
    async function start(){
      const response=await fetch(url,{signal:abort.signal,referrerPolicy:"no-referrer",cache:"no-store"});
      if(!response.ok||!response.body)throw Error("Model unavailable");
      const parts:Part[]=await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json();
      if(abort.signal.aborted)return;
      const renderer=new THREE.WebGLRenderer({canvas:el,antialias:true,alpha:true});
      renderer.setPixelRatio(Math.min(devicePixelRatio,2));
      const scene=new THREE.Scene(), body=new THREE.Group();
      for(const part of parts){
        const geometry=new THREE.BufferGeometry();
        geometry.setAttribute("position",new THREE.Float32BufferAttribute(part.p,3));
        geometry.setIndex(part.i);
        if(part.n.length)geometry.setAttribute("normal",new THREE.Float32BufferAttribute(part.n,3));
        else geometry.computeVertexNormals();
        body.add(new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:part.color,roughness:.56,metalness:.16,side:THREE.DoubleSide})));
      }
      const box=new THREE.Box3().setFromObject(body);
      body.position.copy(box.getCenter(new THREE.Vector3())).negate();
      const radius=box.getSize(new THREE.Vector3()).length()/2;
      scene.add(body,new THREE.HemisphereLight(0xffffff,0xc9dfff,1.9));
      const light=new THREE.DirectionalLight(0xfff6e0,2.35);
      light.position.set(4,-5,9);scene.add(light);
      const camera=new THREE.PerspectiveCamera(35,1,radius*.005,radius*90);
      camera.up.set(0,0,1);
      const orbit=new OrbitControls(camera,el);
      orbit.minDistance=radius*.23;orbit.maxDistance=radius*14;
      const draw=()=>renderer.render(scene,camera);
      orbit.addEventListener("change",draw);
      const marks=new THREE.Group();scene.add(marks);
      const pts:THREE.Vector3[]=[];
      const dot=new THREE.SphereGeometry(radius*.021,18,12);
      const dotInk=new THREE.MeshBasicMaterial({color:0xff5527,depthTest:false});
      const lineInk=new THREE.LineBasicMaterial({color:0xff5527,depthTest:false});
      function clear(){
        for(const m of marks.children)if(m instanceof THREE.Line)m.geometry.dispose();
        marks.clear();pts.length=0;setReading("");draw();
      }
      function reset(){
        orbit.target.set(0,0,0);
        camera.position.set(.72,-1,.88).normalize().multiplyScalar(radius*3.12/Math.min(1,camera.aspect));
        orbit.update();draw();
      }
      function resize(){
        const w=el.clientWidth,h=el.clientHeight;
        if(w<1||h<1)return;
        camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);draw();
      }
      resize();reset();
      const observer=new ResizeObserver(resize);observer.observe(el);
      const ray=new THREE.Raycaster();
      let down:PointerEvent|undefined;
      const begin=(e:PointerEvent)=>{down=e.isPrimary?e:undefined;};
      const pick=(e:PointerEvent)=>{
        if(!measuring.current||!down||down.pointerId!==e.pointerId||Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>5)return;
        const rect=el.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),camera);
        const point=ray.intersectObject(body,true)[0]?.point;
        if(!point)return;
        if(pts.length===2)clear();
        pts.push(point);
        const marker=new THREE.Mesh(dot,dotInk);marker.position.copy(point);marker.renderOrder=3;marks.add(marker);
        if(pts.length===2){
          const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),lineInk);
          line.renderOrder=2;marks.add(line);setReading(pts[0].distanceTo(pts[1]).toFixed(2)+" mm");
        }else setReading("1");
        draw();
      };
      el.addEventListener("pointerdown",begin);el.addEventListener("pointerup",pick);
      actions.current={reset,clear,zoom:(by)=>{
        const v=camera.position.clone().sub(orbit.target);
        camera.position.copy(orbit.target).addScaledVector(v,by);orbit.update();draw();
      }};
      dispose=()=>{
        observer.disconnect();el.removeEventListener("pointerdown",begin);el.removeEventListener("pointerup",pick);
        orbit.dispose();body.children.forEach(m=>{if(m instanceof THREE.Mesh){m.geometry.dispose();m.material.dispose();}});
        marks.children.forEach(m=>{if(m instanceof THREE.Line)m.geometry.dispose();});
        dot.dispose();dotInk.dispose();lineInk.dispose();renderer.dispose();actions.current=undefined;
      };
      setLoaded(true);
    }
    start().catch(()=>{if(!abort.signal.aborted)fallback();});
    return ()=>{abort.abort();dispose();};
  },[url,fallback]);
  return <div className="cad-stage">
    <canvas ref={canvas} aria-label={t("Interactive STEP model","نموذج STEP تفاعلي")} style={{cursor:measure?"crosshair":"grab"}}/>
    <div className="cad-tools">
      <button disabled={!loaded} aria-label={t("Zoom in","تكبير")} onClick={()=>actions.current?.zoom(.8)}>+</button>
      <button disabled={!loaded} aria-label={t("Zoom out","تصغير")} onClick={()=>actions.current?.zoom(1.25)}>−</button>
      <button disabled={!loaded} onClick={()=>{actions.current?.reset();actions.current?.clear();}}>{t("Reset","إعادة ضبط")}</button>
      <button disabled={!loaded} aria-pressed={measure} onClick={()=>{measuring.current=!measure;setMeasure(!measure);actions.current?.clear();}}>{t("Measure","قياس")}</button>
    </div>
    <output aria-live="polite">{!loaded?t("Loading assembly…","جارٍ تحميل النموذج…"):!measure?t("Drag to rotate · Scroll or pinch to zoom","اسحب للتدوير · قرّب بإصبعين"):!reading?t("Select two points on the model","اختر نقطتين على النموذج"):reading==="1"?t("Select the second point","اختر النقطة الثانية"):<><bdi>≈ {reading}</bdi> · {t("Tap to restart","انقر للقياس مجددًا")}</>}</output>
  </div>;
}
