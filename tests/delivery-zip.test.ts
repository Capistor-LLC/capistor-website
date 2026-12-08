import { expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { deliveryZip } from "../src/commerce/deliveryZip.js";
import type { ProjectFile } from "../src/commerce/types.js";

const bytes=new TextEncoder().encode("PCB");
const file={filename:"../board.step",size_bytes:3,sha256:createHash("sha256").update(bytes).digest("hex"),status:"approved"} as ProjectFile;
it("keeps all verified files, even with unsafe or duplicate names",async()=>{
  const zip=await deliveryZip([file,file,{...file,filename:"AUX.csv"}],async()=>bytes.buffer);
  const data=unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.keys(data)).toEqual(["_board.step","_board (2).step","_AUX.csv"]);
  for(const value of Object.values(data))expect(value).toEqual(bytes);
});
it("rejects missing, quarantined and corrupt files without returning a partial ZIP",async()=>{
  const get=vi.fn(async()=>bytes.buffer);
  await expect(deliveryZip([],get)).rejects.toThrow();
  await expect(deliveryZip([{...file,status:"quarantined"}],get)).rejects.toThrow();
  expect(get).not.toHaveBeenCalled();
  await expect(deliveryZip([file,{...file,sha256:"0".repeat(64)}],get)).rejects.toThrow(/verification/);
  await expect(deliveryZip([{...file,size_bytes:5}],get)).rejects.toThrow(/verification/);
});
