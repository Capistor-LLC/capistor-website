import { GetObjectCommand } from "@aws-sdk/client-s3";
import { guideSchema } from "../src/commerce/guideSchema.js";
import { env, storage } from "./runtime.js";
import { HttpError, sha256 } from "./policy.js";

export function guideKey(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new HttpError(404, "Guide unavailable");
  return "guides/" + sha256(token) + ".json";
}
export async function deliveryGuide(raw: Buffer) {
  if (raw.length !== 43) throw new HttpError(404, "Guide unavailable");
  const Key = guideKey(raw.toString());
  const object = await storage().send(new GetObjectCommand({Bucket: env("R2_BUCKET"), Key})).catch((e) => {
    if (e?.$metadata?.httpStatusCode === 404) throw new HttpError(404, "Guide unavailable");
    throw new HttpError(503, "Unable to load this guide");
  });
  if (!object.Body || !object.ContentLength || object.ContentLength > 1300000)
    throw new HttpError(503, "Unable to load this guide");
  return guideSchema.parse(JSON.parse(await object.Body.transformToString()));
}
