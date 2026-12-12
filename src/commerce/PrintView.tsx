import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { palette, type Colour } from "./printModel";
export default function PrintView({
  points,
  colours,
  ar,
}: {
  points: Float32Array;
  colours: Colour[];
  ar: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [unavailable, fail] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const canvas = ref.current;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      fail(true);
      return;
    }
    const scene = new T.Scene(),
      geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.BufferAttribute(points.slice(), 3));
    geometry.center();
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new T.Vector3());
    const radius = size.length() / 2;
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 100 * radius);
    cam.up.set(0, 0, 1);
    cam.position.set(radius * 2, -radius * 3, radius * 2);
    const controls = new OrbitControls(cam, canvas);
    controls.enablePan = false;
    controls.minZoom = 0.5;
    controls.maxZoom = 8;
    renderer.localClippingEnabled = true;
    const mats = colours.map((c, i) => {
      const z = size.z / colours.length;
      // Clip only internal transitions. Clipping flush with the outside
      // faces makes planar tops and bottoms disappear at some view angles.
      const clippingPlanes: T.Plane[] = [];
      if (i > 0)
        clippingPlanes.push(new T.Plane(new T.Vector3(0, 0, 1), size.z / 2 - z * i));
      if (i + 1 < colours.length)
        clippingPlanes.push(new T.Plane(new T.Vector3(0, 0, -1), z * (i + 1) - size.z / 2));
      const m = new T.MeshStandardMaterial({
        color: palette[c],
        roughness: 0.65,
        side: T.DoubleSide,
        clippingPlanes,
      });
      scene.add(new T.Mesh(geometry, m));
      return m;
    });
    const light = new T.DirectionalLight(0xffffff, 2.2);
    light.position.set(-2, -4, 5);
    scene.add(new T.HemisphereLight(0xffffff, 0xa0cadd, 1.8), light);
    const draw = () => renderer.render(scene, cam);
    const resize = new ResizeObserver(() => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      const scale = (radius * 1.12) / Math.min(w, h);
      cam.left = -w * scale;
      cam.right = w * scale;
      cam.top = h * scale;
      cam.bottom = -h * scale;
      cam.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(w, h, false);
      draw();
    });
    resize.observe(canvas);
    controls.addEventListener("change", draw);
    return () => {
      resize.disconnect();
      controls.dispose();
      geometry.dispose();
      mats.forEach((m) => m.dispose());
      renderer.dispose();
    };
  }, [points, colours]);
  return unavailable ? (
    <p>
      {ar
        ? "المعاينة ثلاثية الأبعاد غير متاحة"
        : "3D preview unavailable on this device."}
    </p>
  ) : (
    <canvas
      aria-label={ar ? "معاينة النموذج" : "Rotate and zoom your part"}
      ref={ref}
    />
  );
}
