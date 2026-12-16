import { z } from "zod";
import { authenticate } from "./auth.js";
import { env } from "./runtime.js";
import { HttpError } from "./policy.js";
import { requestOriginAllowed } from "./environment.js";
import { bucket, read } from "./event-ledger.js";
import { projectAccess } from "./event-project.js";
import { supabaseFetch } from "../src/lib/supabaseFetch.js";
import type { ProjectMedia } from "../src/commerce/eventVisitModel.js";

// Only the view goes to the client. The storage object names are private.
export type Gallery = {
  view: ProjectMedia;
  files: { id: string; original: string; poster: string }[];
};
const query = z
  .object({
    id: z.uuid(),
    key: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    poster: z.boolean(),
  })
  .strict();
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
  "Accept-Ranges": "none",
};
const fail = (status: number) => new Response(null, { status, headers });
// Fetch a complete protected blob. Native video seeking then happens locally.
// Neither redirects nor a storage URL or bearer link are returned to the browser.
export async function projectMedia(req: Request): Promise<Response> {
  try {
    if (req.method !== "POST") return fail(405);
    if (!requestOriginAllowed(req.headers.get("origin") ?? undefined))
      return fail(403);
    const ctx = await authenticate(
      req.headers.get("authorization") ?? undefined,
    );
    if (
      !req.headers.get("content-type")?.startsWith("application/json") ||
      Number(req.headers.get("content-length")) > 1024
    )
      return fail(400);
    const input = query.safeParse(await req.json().catch(() => null));
    if (!input.success) return fail(400);
    const { id, key, poster } = input.data;
    const r = await read(ctx.db.storage, id);
    if (!r.project || !r.gallery || r.hash || r.shared) return fail(404);
    projectAccess(ctx, r.project);
    const item = r.gallery.view.items.find((i) => i.id === key);
    const file = r.gallery.files.find((f) => f.id === key);
    if (!file || !item) return fail(404);
    if (req.headers.has("range")) return fail(416);
    const digest = poster ? file.poster : file.original;
    if (!/^[a-f0-9]{64}$/.test(digest)) return fail(404);
    const video = !poster && item.kind === "video";
    const type = video ? "video/mp4" : "image/jpeg";
    const name = digest + (video ? ".mp4" : ".jpg");
    const auth = env("SUPABASE_SERVICE_ROLE_KEY");
    const src = await supabaseFetch(
      new URL(
        "/storage/v1/object/authenticated/" +
          bucket +
          "/" +
          id +
          "/gallery/" +
          name,
        env("SUPABASE_URL"),
      ),
      {
        headers: { apikey: auth, Authorization: "Bearer " + auth },
        redirect: "error",
        signal: req.signal,
        cache: "no-store",
      },
    );
    if (
      src.status !== 200 ||
      !src.body ||
      src.headers.get("content-type")?.split(";")[0] !== type
    ) {
      await src.body?.cancel();
      return fail(404);
    }
    return new Response(src.body, {
      headers: {
        ...headers,
        "Content-Type": type,
        "Content-Disposition": "inline",
      },
    });
  } catch (e) {
    return fail(e instanceof HttpError ? e.status : 503);
  }
}
