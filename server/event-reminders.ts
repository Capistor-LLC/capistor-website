import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  localTime,
  stamp,
  type Member,
} from "../src/commerce/eventVisitModel.js";
import type { BillingView } from "../src/commerce/eventBilling.js";
import { billingView } from "./event-billing.js";
import { bucket, read, type RecordData } from "./event-ledger.js";
import { allRows } from "./pagination.js";
import { check, type database } from "./runtime.js";
import { sendZoho, ConnectionFailure } from "./zoho.js";

type DB = ReturnType<typeof database>;
const stages = {
  open: "A billing update is available in your private workspace.",
  due: "A payment is due today.",
  overdue: "A payment remains outstanding.",
  approaching: "An outstanding payment could soon pause new services.",
  paused: "New services are paused while a payment remains outstanding.",
};
const hash = (key: string) => createHash("sha256").update(key).digest("hex");
export function reminderStage(view: BillingView, day: string) {
  const oldest = view.bills.find((x) => x.balance > 0);
  if (
    !oldest ||
    view.reports.some((x) => x.status === "Checking" && x.purpose !== "Reserve")
  )
    return;
  const age = (stamp(day + "T00:00") - stamp(oldest.due + "T00:00")) / 86400000;
  const stage =
    day >= oldest.pause
      ? "paused"
      : age >= 6
        ? "approaching"
        : age > 0
          ? "overdue"
          : age === 0
            ? "due"
            : "open";
  return { stage, ref: oldest.ref } as const;
}
function eligible(m: Member) {
  return m.finance && !!m.remindersApproved?.at && !!m.remindersApproved.by;
}
function candidate(r: RecordData, userId: string, day: string) {
  const m = r.project?.members.find((x) => x.id === userId && eligible(x));
  if (!r.settlement || !m || r.shared || r.hash) return;
  const due = reminderStage(billingView(r, false), day);
  if (!due) return;
  const key = hash(JSON.stringify([r.id, m.id, due.ref, due.stage]));
  return { email: m.email, stage: due.stage, key };
}
// Recipients are rechecked against Auth and the current immutable revision.
// One private object per account, recipient, reference and stage. Never store
// the address, message contents, amounts or identifiers in the receipt.
export async function deliverReminder(
  db: DB,
  r: RecordData,
  userId: string,
  day: string,
) {
  const first = candidate(r, userId, day);
  if (!first) return;
  const receipts = db.storage.from(bucket);
  const path = "reminders/" + first.key + ".json";
  const user = await db.auth.admin.getUserById(userId);
  const u = user.data?.user;
  if (
    user.error ||
    !u ||
    u.id !== userId ||
    !u.email_confirmed_at ||
    u.is_anonymous ||
    u.email?.toLowerCase() !== first.email ||
    u.deleted_at ||
    (u.banned_until && Date.parse(u.banned_until) > Date.now())
  )
    return;
  if (
    check(
      await db
        .from("staff_members")
        .select("user_id")
        .eq("user_id", userId)
        .maybeSingle(),
    )
  )
    return;
  const current = candidate(await read(db.storage, r.id), userId, day);
  if (!current || current.key !== first.key || current.email !== first.email)
    return;
  const message = randomUUID();
  const lock = await receipts.upload(
    path,
    Buffer.from(JSON.stringify({ message, day })),
    { contentType: "application/json", upsert: false, cacheControl: "0" },
  );
  if (lock.error && /duplicate|exists|conflict/i.test(lock.error.message))
    return;
  check(lock);
  try {
    await sendZoho(message, {
      to: [current.email],
      subject: "Capistor · Billing reminder",
      text: [
        "Hello,",
        "",
        stages[current.stage],
        "Please sign in to review Billing & payments or report a bank transfer.",
        "https://capistortechnologies.com/portal",
        "",
        "If you’ve already reported a payment, thank you. We’ll verify it and update the portal.",
        "",
        "Kind regards,",
        "Capistor Technologies",
      ].join("\n"),
    });
  } catch (error) {
    // A connection failure precedes SMTP submission. Keep the claim if the
    // delivery result is ambiguous so an automatic retry cannot send twice.
    if (error instanceof ConnectionFailure)
      check(await receipts.remove([path]));
    throw error;
  }
}
export async function invoiceReminders(db: DB, scheduled: number) {
  const when = localTime(scheduled);
  if (
    process.env.DEPLOYMENT_ENV !== "production" ||
    process.env.STRIPE_MODE !== "live" ||
    when.slice(11) !== "10:00" ||
    Math.abs(Date.now() - scheduled) > 600000
  )
    return;
  const folders = await allRows((a, b) =>
    db.storage
      .from(bucket)
      .list("", {
        offset: a,
        limit: b - a + 1,
        sortBy: { column: "name", order: "asc" },
      }),
  );
  for (const folder of folders) {
    if (!z.uuid().safeParse(folder.name).success) continue;
    const r = await read(db.storage, folder.name);
    if (!r.settlement) continue;
    for (const m of r.project?.members.filter(eligible) ?? []) {
      try {
        await deliverReminder(db, r, m.id, when.slice(0, 10));
      } catch {
        console.warn("Private billing reminder needs review.");
      }
    }
  }
}
