import { GetObjectCommand } from "@aws-sdk/client-s3";
import { guideSchema, type Guide } from "../src/commerce/guideSchema.js";
import { check, database, env, storage } from "./runtime.js";
import { HttpError, sha256 } from "./policy.js";

export function guideKey(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new HttpError(404, "Guide unavailable");
  return "guides/" + sha256(token) + ".json";
}

const denied = () => new HttpError(403, "Check the guide link and password");
const encoder = new TextEncoder();
// Independently generated 125-bit access codes only, never user-chosen passwords.
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newGuidePassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(25));
  return Array.from(bytes, byte => alphabet[byte & 31]).join("").match(/.{5}/g)!.join("-");
}
function normalize(value: string) {
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  if (code.length !== 25 || [...code].some(c => !alphabet.includes(c))) throw denied();
  return code;
}
async function cipherKey(token: string, password: string) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(normalize(password)), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name:"HKDF", hash:"SHA-256", salt:encoder.encode(token),
    info:encoder.encode("capistor/private-guide/v1"),
  }, material, {name:"AES-GCM",length:256}, false, ["encrypt","decrypt"]);
}
export async function sealGuide(guide: Guide, token: string, password: string) {
  const bytes = encoder.encode(JSON.stringify(guideSchema.parse(guide)));
  if (bytes.length > 1300000) throw Error("Guide is too large");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:"AES-GCM",iv},await cipherKey(token,password),bytes);
  return JSON.stringify({v:1, iv:Buffer.from(iv).toString("base64"), data:Buffer.from(ciphertext).toString("base64")});
}
export async function openGuide(json: string, token: string, password: string) {
  try {
    const {v,iv,data} = JSON.parse(json);
    if (v !== 1 || typeof iv !== "string" || typeof data !== "string") throw denied();
    const bytes = await crypto.subtle.decrypt(
      {name:"AES-GCM",iv:Uint8Array.from(Buffer.from(iv,"base64"))},
      await cipherKey(token,password),Uint8Array.from(Buffer.from(data,"base64")),
    );
    return guideSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    throw denied();
  }
}
export async function deliveryGuide(raw: Buffer, ip = "unknown") {
  // Reject the previous link-only protocol, including requests from stale tabs.
  if (raw.length > 512 || raw[0] !== 123) throw new HttpError(404, "Guide unavailable");
  let request;
  try { request = JSON.parse(raw.toString()); } catch { throw denied(); }
  if (typeof request?.token !== "string" || typeof request.password !== "string") throw denied();
  const Key = guideKey(request.token);
  const password = normalize(request.password);
  const allowed = check(await database().rpc("consume_api_limit", {
    p_key:"unlock-guide:" + sha256(ip), p_limit:12, p_seconds:300,
  }));
  if (!allowed) throw new HttpError(429, "Please wait five minutes and try again.");
  const object = await storage().send(new GetObjectCommand({Bucket: env("R2_BUCKET"), Key})).catch((e) => {
    if (e?.$metadata?.httpStatusCode === 404) throw denied();
    throw new HttpError(503, "Unable to load this guide");
  });
  if (!object.Body || !object.ContentLength || object.ContentLength > 1800000)
    throw new HttpError(503, "Unable to load this guide");
  return openGuide(await object.Body.transformToString(),request.token,password);
}
