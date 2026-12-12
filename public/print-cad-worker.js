// Only tessellate the selected local CAD file. No design data leaves this worker.
self.onmessage = async ({ data: { format, bytes } }) => {
  try {
    importScripts("/print-cad/occt-import-js.js");
    const occt = await self.occtimportjs({
      locateFile: (name) => "/print-cad/" + name,
    });
    const result = occt[format](new Uint8Array(bytes), {
      linearUnit: "millimeter",
      linearDeflectionType: "absolute_value",
      linearDeflection: 0.035,
      angularDeflection: 0.32,
    });
    if (!result.success || !result.meshes.length) throw Error();
    const len = result.meshes.reduce((n, m) => n + m.index.array.length * 3, 0);
    if (len > 900000) throw Error();
    const xyz = new Float32Array(len);
    let i = 0;
    for (const m of result.meshes)
      for (const idx of m.index.array)
        for (let j = 0; j < 3; j++)
          xyz[i++] = m.attributes.position.array[3 * idx + j];
    self.postMessage(xyz, [xyz.buffer]);
  } catch {
    self.postMessage(null);
  }
};
