// node --import tsx scripts/prepare-guide.ts /path/to/guide.json
// The input contains only display copy and one or two local JPEG paths in renders.
// Keep it outside Git. Upload only sealed.json to its indicated private R2 key.
// Delete that one object to revoke the link. No order or checkout is created.
import { randomBytes } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { guideSchema } from "../src/commerce/guideSchema.js";
import { guideKey, newGuidePassword, sealGuide } from "../server/delivery-guide.js";
const input = resolve(process.argv[2]);
const spec = JSON.parse(readFileSync(input, "utf8"));
spec.renders = spec.renders.map((path: string) => {
  const bytes = readFileSync(resolve(dirname(input), path));
  if (bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length-2) !== 0xffd9)
    throw Error("Only JPEG previews can be used.");
  return bytes.toString("base64");
});
const password = newGuidePassword();
const token = randomBytes(32).toString("base64url");
const key = guideKey(token);
const json = await sealGuide(guideSchema.parse(spec), token, password);
const dir = resolve(".local", key.slice(0,-5));
mkdirSync(dir, { recursive:true, mode:0o700 });
writeFileSync(dir+"/password.txt",password+"\n",{mode:0o600,flag:"wx"});
writeFileSync(dir+"/sealed.json", json, {mode:0o600,flag:"wx"});
writeFileSync(dir+"/link.txt","https://capistortechnologies.com/portal/guide#"+token+"\n",{mode:0o600,flag:"wx"});
console.log(key);
