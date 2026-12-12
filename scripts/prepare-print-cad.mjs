// Precompile Emscripten's fixed embind wrappers at build time. The web worker
// can then run the OCCT importer under a policy that forbids JS evaluation.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const lib = "node_modules/occt-import-js/dist/";
const out = "dist/print-cad/";
mkdirSync(out, { recursive: true });
mkdirSync(".local", { recursive: true });
for (const file of [
  "occt-import-js.wasm",
  "license.occt-import-js.txt",
  "license.occt.txt",
])
  copyFileSync(lib + file, out + file);
const source = readFileSync(lib + "occt-import-js.js", "utf8");
const dynamic = /newFunc\(Function,(args|params)\)/g;
if (Array.from(source.matchAll(dynamic)).length !== 2)
  throw Error("Review OCCT bindings before shipping this update");
const capture = source.replace(
  dynamic,
  "(Module.record($1),newFunc(Function,$1))",
);
writeFileSync(".local/print-bindings.cjs", capture);
const shapes = new Map();
const occt = await require("../.local/print-bindings.cjs")({
  wasmBinary: readFileSync(lib + "occt-import-js.wasm"),
  record(args) {
    shapes.set(
      JSON.stringify(args),
      "function(" + args.slice(0, -1).join(",") + "){" + args.at(-1) + "}",
    );
  },
});
for (const [fn, ext] of [
  ["ReadStepFile", "stp"],
  ["ReadIgesFile", "igs"],
]) {
  const input = readFileSync(
    lib + "../test/testfiles/cube-10x10mm/Cube 10x10." + ext,
  );
  if (
    !occt[fn](input, {
      linearUnit: "millimeter",
      linearDeflectionType: "absolute_value",
      linearDeflection: 0.035,
      angularDeflection: 0.32,
    }).success
  )
    throw Error("CAD smoke check failed");
}
if (!shapes.size) throw Error("No CAD bindings");
const lookup =
  "const compiledWrappers = new Map([" +
  [...shapes]
    .map(([key, fn]) => "[" + JSON.stringify(key) + "," + fn + "]")
    .join(",") +
  "]);\n";
const compiled = source.replace(
  dynamic,
  "compiledWrappers.get(JSON.stringify($1))",
);
writeFileSync(
  out + "occt-import-js.js",
  "// OCCT importer modified to precompile bindings for Capistor. See accompanying licences.\n" +
    lookup +
    compiled,
);
