// Run once in a server-only environment before enabling scheduled owner mail.
// Existing state is never reset, and historical traffic is never replayed.
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { OWNER_EMAIL } from "../server/owner.ts";
assert(
  process.argv.includes("--enable"),
  "Pass --enable to initialise the owner alert cursor",
);
const db = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const bucket = "owner-alerts-private";
const owner = await db
  .from("staff_members")
  .select("user_id")
  .eq("email", OWNER_EMAIL)
  .eq("role", "owner")
  .eq("active", true)
  .single();
assert(owner.data && !owner.error, "Active owner required");
const buckets = await db.storage.listBuckets();
assert(!buckets.error);
if (!buckets.data.some((b) => b.id === bucket)) {
  const result = await db.storage.createBucket(bucket, {
    public: false,
    fileSizeLimit: 4096,
    allowedMimeTypes: ["application/json"],
  });
  assert(!result.error, "Could not create private owner alert bucket");
}
assert.equal((await db.storage.getBucket(bucket)).data?.public, false);
const store = db.storage.from(bucket);
const files = await store.list();
assert(!files.error);
for (const cursor of ["activity.json", "projects.json"])
  if (!files.data.some((f) => f.name === cursor)) {
    const since = Date.now();
    const saved = await store.upload(
      cursor,
      Buffer.from(JSON.stringify({ since, through: since })),
      { contentType: "application/json", upsert: false, cacheControl: "0" },
    );
    assert(!saved.error, "Owner alert cursor could not be initialized");
  }
console.log("Private owner alert checkpoint ready.");
