// Run with Node --env-file=<private server environment> scripts/setup-printing.mjs --enable-printing
// Only initializes missing resources. Existing printer schedules and stock are never replaced.
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
assert(
  process.argv.includes("--enable-printing"),
  "Specify --enable-printing to provision print checkout",
);
const db = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
async function read(query) {
  const { error, data } = await query;
  if (error) throw Error(error.message);
  return data;
}
const settings = await read(
  db
    .from("business_settings")
    .select("legal_approved,stripe_enabled,terms,privacy,refund_policy")
    .single(),
);
assert(
  Object.values(settings).every(Boolean),
  "Confirm store terms and Stripe configuration first",
);
const fixed = {
  id: "e2694a1f-ae03-47d8-9d20-f44ee2a88774",
  slug: "3d-printing",
  kind: "service",
  currency: "AED",
  tax_mode: "none",
  tax_bps: 0,
  published: false,
  checkout_enabled: false,
  requires_quote: false,
  agreement_required: false,
  booking_required: false,
};
const existing = await read(
  db
    .from("shop_items")
    .select(Object.keys(fixed).join(","))
    .or("id.eq." + fixed.id + ",slug.eq." + fixed.slug),
);
if (existing.length)
  assert.deepEqual(existing, [fixed], "Check existing catalogue configuration");
const name = "print-jobs-private";
const buckets = await read(db.storage.listBuckets());
if (!buckets.some((b) => b.name === name))
  await read(
    db.storage.createBucket(name, {
      public: false,
      fileSizeLimit: 6000000,
      allowedMimeTypes: ["application/json", "application/octet-stream"],
    }),
  );
const bucket = await read(db.storage.getBucket(name));
assert.equal(bucket.public, false);
if (bucket.file_size_limit) assert(bucket.file_size_limit >= 5100000);
for (const mime of ["application/json", "application/octet-stream"])
  if (bucket.allowed_mime_types)
    assert(bucket.allowed_mime_types.includes(mime));
const store = db.storage.from(name);
const state = await read(
  store.list("state", { limit: 1, sortBy: { column: "name", order: "desc" } }),
);
if (!state.length) {
  const initial = {
    version: 1,
    enabled: true,
    stock: {},
    blocked: [],
    log: [],
    holds: [],
  };
  await read(
    store.upload(
      "state/0000000001.json",
      Buffer.from(JSON.stringify(initial)),
      { contentType: "application/json", upsert: false },
    ),
  );
}
const response = await fetch(
  store.getPublicUrl("state/0000000001.json").data.publicUrl,
);
assert(
  [400, 401, 403, 404].includes(response.status),
  "Confirm private storage access",
);
if (!existing.length)
  await read(
    db
      .from("shop_items")
      .insert({
        ...fixed,
        title: "3D printing · Bambu Lab A1",
        category: "3D printing",
        summary: "Custom parts for Dubai pickup.",
        scope: "FDM printing to the configuration recorded with this order.",
        exclusions: "No design changes, assembly or shipping.",
        delivery_days: 1,
        revision_limit: 0,
        price_minor: 3000,
      }),
  );
console.log("Private storage, initial schedule and hidden service verified.");
