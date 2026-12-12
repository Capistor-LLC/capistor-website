import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { type Mesh, type BufferGeometry } from "three";
import { unzipSync, strFromU8 } from "fflate";
import { measure, maxTriangles } from "./printModel.js";
const cad: Record<string, string> = {
  step: "ReadStepFile",
  stp: "ReadStepFile",
  iges: "ReadIgesFile",
  igs: "ReadIgesFile",
  brep: "ReadBrepFile",
};
function convert(bytes: ArrayBuffer, format: string) {
  return new Promise<Float32Array>((resolve, reject) => {
    const worker = new Worker("/print-cad-worker.js");
    const timeout = setTimeout(() => finish(), 25000);
    function finish(x?: Float32Array) {
      clearTimeout(timeout);
      worker.terminate();
      if (x) resolve(x);
      else reject(Error("mesh"));
    }
    worker.onmessage = (e) => finish(e.data);
    worker.onerror = () => finish();
    worker.postMessage({ format, bytes }, [bytes]);
  });
}
function positions(g: BufferGeometry) {
  const mesh = g.index ? g.toNonIndexed() : g;
  const points = mesh.getAttribute("position");
  if (!points || points.count > 3 * maxTriangles) throw Error("mesh");
  return new Float32Array(points.array);
}
// Only the basic single-object Core 3MF subset. Do not follow links,
// use embedded slicer settings or try to execute machine instructions.
function from3mf(bytes: ArrayBuffer) {
  let found = false;
  const models = Object.values(
    unzipSync(new Uint8Array(bytes), {
      filter: (f) => {
        if (!/\.model$/i.test(f.name)) return false;
        if (found || f.originalSize > 12000000) throw Error("mesh");
        found = true;
        return true;
      },
    }),
  );
  if (models.length !== 1) throw Error("mesh");
  const source = strFromU8(models[0]);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error("mesh");
  const d = new DOMParser().parseFromString(source, "application/xml");
  if (
    d.querySelector("parsererror,component,[transform]") ||
    d.querySelectorAll("object").length !== 1 ||
    d.querySelectorAll("item").length !== 1
  )
    throw Error("mesh");
  const unit = d.documentElement.getAttribute("unit") || "millimeter";
  const scale = (
    { millimeter: 1, centimeter: 10, inch: 25.4, meter: 1000 } as Record<
      string,
      number
    >
  )[unit];
  if (!scale) throw Error("mesh");
  const vertices = Array.from(d.querySelectorAll("vertex"), (v) =>
    ["x", "y", "z"].map((k) => parseFloat(v.getAttribute(k) || "") * scale),
  );
  const faces = d.querySelectorAll("triangle");
  if (faces.length > maxTriangles) throw Error("mesh");
  const result = new Float32Array(faces.length * 9);
  faces.forEach((f, i) =>
    ["v1", "v2", "v3"].forEach((k, j) =>
      result.set(vertices[parseInt(f.getAttribute(k) || "")], i * 9 + j * 3),
    ),
  );
  return result;
}
export function canonical(points: Float32Array) {
  if (!points.length || points.length % 9 || points.length > 9 * maxTriangles)
    throw Error("mesh");
  const bytes = new Uint8Array(84 + (points.length / 9) * 50),
    v = new DataView(bytes.buffer);
  v.setUint32(80, points.length / 9, true);
  for (let i = 0; i < points.length; i++)
    v.setFloat32(96 + Math.floor(i / 9) * 50 + (i % 9) * 4, points[i], true);
  const shape = measure(bytes);
  return { bytes, shape, points };
}
export async function importPart(file: File) {
  if (file.size > 12000000) throw Error("large");
  const ext = file.name.split(".").pop()!.toLowerCase(),
    bytes = await file.arrayBuffer();
  if (Object.prototype.hasOwnProperty.call(cad, ext))
    return canonical(await convert(bytes, cad[ext]));
  if (ext === "3mf") return canonical(from3mf(bytes));
  if (ext === "stl") {
    const binary =
      bytes.byteLength >= 84 &&
      new DataView(bytes).getUint32(80, true) * 50 + 84 === bytes.byteLength;
    if (
      !binary &&
      !/^\s*solid\b/i.test(new TextDecoder().decode(bytes.slice(0, 80)))
    )
      throw Error("mesh");
    return canonical(positions(new STLLoader().parse(bytes)));
  }
  if (ext === "ply") return canonical(positions(new PLYLoader().parse(bytes)));
  if (ext === "obj") {
    const obj = new OBJLoader().parse(new TextDecoder().decode(bytes));
    const meshes = obj.children.filter((o) => (o as Mesh).isMesh) as Mesh[];
    if (meshes.length === 1) return canonical(positions(meshes[0].geometry));
  }
  throw Error("mesh");
}
