// Convert trusted STEP geometry offline. No WASM or external CAD service in the browser.
// node scripts/step-preview.cjs assembly.step preview.gz [palette.json]
const fs = require("node:fs");
const {gzipSync} = require("node:zlib");
const [input, output, palette] = process.argv.slice(2);
const colors = palette ? JSON.parse(fs.readFileSync(palette)) : {};
require("occt-import-js")().then(occt => {
  const model = occt.ReadStepFile(fs.readFileSync(input), {
    linearUnit:"millimeter",linearDeflectionType:"absolute_value",linearDeflection:0.018,angularDeflection:0.29,
  });
  if (!model.success || !model.meshes.length) throw Error("STEP conversion failed");
  const rounded = a => a.map(n=>Math.round(n*10000)/10000);
  const meshes = model.meshes.map((m,i) => ({
    p:rounded(m.attributes.position.array), n:rounded(m.attributes.normal?.array||[]),
    i:m.index.array, color:colors[i] || (m.color ? "#"+m.color.map(v=>Math.round(v*255).toString(16).padStart(2,"0")).join("") : "#b8c4d0"),
  }));
  fs.writeFileSync(output,gzipSync(JSON.stringify(meshes),{level:9}),{mode:0o600});
});
