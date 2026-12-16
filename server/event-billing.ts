import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { RecordData } from "./event-ledger.js";
import { HttpError } from "./policy.js";
import {
  localTime,
  type ServiceTerms,
} from "../src/commerce/eventVisitModel.js";
import {
  pauseDay,
  type BankReport,
  type BillingView,
} from "../src/commerce/eventBilling.js";
import { issues, totals, type Entry } from "../src/commerce/eventLedger.js";

// Invoice and payment amounts are always resolved against the existing
// ledger. An unapplied bank deposit is held separately until allocated.
type AccountBill = {
  ref: string;
  issued: string;
  due: string;
  lines: { row: string; label: string }[];
  payments: string[];
  pdf?: string;
  visit?: string;
};
type Receipt = {
  reference: string;
  date: string;
  amount: number;
  deposit: number;
  payments: string[];
  report?: string;
};
export type Settlement = {
  terms?: ServiceTerms;
  package: Omit<BillingView["package"], "amount"> & {
    charge: string;
    payment: string;
  };
  bills: AccountBill[];
  reports: (BankReport & { reference: string; by: string })[];
  receipts: Receipt[];
  draws: string[];
};
const money = z.number().int().positive().max(999999999);
const ref = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[^\r\n]+$/);
const transfer = { amount: money, date: z.iso.date(), reference: ref };
export const billingInputs = [
  z.object({ action: z.literal("transfer"), ...transfer, purpose: ref }),
  z.object({ action: z.literal("unmatched"), report: z.uuid() }),
  z.object({
    action: z.literal("verify-bank"),
    ...transfer,
    report: z.uuid().optional(),
    allocations: z.array(z.object({ bill: ref, amount: money })).max(100),
    deposit: money.or(z.literal(0)),
    confirmed: z.literal(true),
  }),
  z.object({
    action: z.literal("apply-reserve"),
    bill: ref,
    amount: money,
    confirmed: z.literal(true),
  }),
  z.object({
    action: z.literal("charge"),
    ref,
    due: z.iso.date(),
    amount: money,
    label: z.string().trim().min(2).max(160),
    visit: z.uuid().optional(),
    confirmed: z.literal(true),
  }),
] as const;
type Action = z.infer<(typeof billingInputs)[number]>;
function requireOk(
  ok: unknown,
  reason = "Check the amounts and payment details.",
): asserts ok {
  if (!ok) throw new HttpError(409, reason);
}
const canonical = (s: string) => s.toUpperCase().replace(/\s+/g, "");
export function billingView(r: RecordData, owner: boolean): BillingView {
  const data = r.settlement!,
    entries = new Map(r.ledger.rows.map((x) => [x.id, x]));
  const used = new Set<string>();
  function row(id: string, payment = false) {
    const item = entries.get(id);
    requireOk(
      item &&
        item.state === "Approved" &&
        item.amount > 0 &&
        (item.kind === "Payment") === payment &&
        !used.has(id),
      "An account entry needs review.",
    );
    used.add(id);
    return item;
  }
  const { charge, payment, ...pkg } = data.package;
  const original = row(charge),
    paid = row(payment, true);
  requireOk(
    original.amount === paid.amount &&
      original.amount === pkg.lines.reduce((sum, l) => sum + l.amount, 0),
  );
  const history = [
    { date: paid.date, label: pkg.ref + " · Package", amount: paid.amount },
  ];
  const bills = data.bills
    .map((b) => {
      const lines = b.lines.map((l) => ({
        label: l.label,
        amount: row(l.row).amount,
      }));
      const total = lines.reduce((sum, l) => sum + l.amount, 0);
      const paid = b.payments.reduce((sum, key) => {
        const payment = row(key, true);
        history.push({
          date: payment.date,
          label:
            b.ref +
            (data.draws.includes(key) ? " · Reserve" : " · Bank transfer"),
          amount: payment.amount,
        });
        return sum + payment.amount;
      }, 0);
      requireOk(total >= paid);
      return {
        ref: b.ref,
        issued: b.issued,
        due: b.due,
        lines,
        pdf: b.pdf,
        total,
        paid,
        balance: total - paid,
        pause: pauseDay(b.due),
      };
    })
    .sort((x, y) => x.due.localeCompare(y.due));
  const balance = bills.reduce((s, b) => s + b.balance, 0);
  requireOk(
    balance === totals(r.ledger.rows).balance,
    "Review the account before allocating funds.",
  );
  const reserve =
    data.receipts.reduce((n, t) => n + t.deposit, 0) -
    data.draws.reduce((n, id) => n + entries.get(id)!.amount, 0);
  for (const t of data.receipts)
    if (t.deposit)
      history.push({
        date: t.date,
        label: "Reserve funded",
        amount: t.deposit,
      });
  const reports = data.reports.map(
    ({ id, date, amount, purpose, status, reference }) => ({
      id,
      date,
      amount,
      purpose,
      status,
      ...(owner ? { reference } : {}),
    }),
  );
  const reserved = r
    .project!.visits.filter((v) =>
      ["Received", "Seen", "Accepted"].includes(v.status),
    )
    .reduce((n, v) => n + (v.consent?.held || 0), 0);
  return {
    bills,
    balance,
    reports,
    reserve,
    reserved,
    package: { ...pkg, amount: paid.amount },
    history: history.sort((x, y) => y.date.localeCompare(x.date)),
  };
}
export function paused(v: BillingView, now = Date.now()) {
  return v.bills.some(
    (b) => b.balance > 0 && localTime(now).slice(0, 10) >= b.pause,
  );
}
export function applyBilling(
  r: RecordData,
  a: { finance: boolean; owner: boolean; staff: boolean },
  b: Action,
  now: number,
  actor: string,
) {
  if (
    !r.settlement ||
    !(a.owner || (b.action === "transfer" && a.finance && !a.staff))
  )
    throw new HttpError(403, "Billing permission required.");
  const data = r.settlement,
    today = localTime(now).slice(0, 10),
    view = billingView(r, a.owner);
  const validBill = (ref: string) => data.bills.find((x) => x.ref === ref);
  const append = (
    date: string,
    kind: Entry["kind"],
    text: string,
    amount: number,
  ) => {
    const id = randomUUID();
    r.ledger.rows.push({
      id,
      date,
      kind,
      text,
      amount,
      visible: false,
      state: "Approved",
      cost: 0,
      start: "",
      end: "",
    });
    return id;
  };
  const report =
    "report" in b && b.report
      ? data.reports.find((x) => x.id === b.report && x.status === "Checking")
      : undefined;
  if ("report" in b && b.report)
    requireOk(report, "Transfer already reviewed or not found.");
  if ("reference" in b) {
    requireOk(b.date <= today && canonical(b.reference).length > 1);
    requireOk(
      !data.receipts.some(
        (t) => canonical(t.reference) === canonical(b.reference),
      ),
      "Bank reference already verified.",
    );
  }
  if (b.action === "transfer") {
    requireOk(
      b.purpose === "Reserve" ||
        view.bills.some((x) => x.ref === b.purpose && x.balance > 0),
    );
    requireOk(
      !data.reports.some(
        (x) =>
          x.status === "Checking" &&
          canonical(x.reference) === canonical(b.reference),
      ),
      "Transfer already reported.",
    );
    data.reports.unshift({
      id: randomUUID(),
      reference: b.reference,
      date: b.date,
      amount: b.amount,
      purpose: b.purpose,
      status: "Checking",
      by: actor,
    });
    return;
  }
  if (b.action === "unmatched") {
    report!.status = "Unmatched";
    return;
  }
  if (b.action === "charge") {
    requireOk(
      b.due >= today &&
        !data.bills.some((x) => canonical(x.ref) === canonical(b.ref)) &&
        canonical(b.ref) !== "RESERVE" &&
        canonical(b.ref) !== canonical(data.package.ref),
      "Enter a new reference and a valid due date.",
    );
    const v = r.project!.visits.find((x) => x.id === b.visit);
    if (b.visit)
      requireOk(
        v &&
          v.status === "Completed" &&
          v.settled === undefined &&
          b.amount <= (v.limitFils ?? 0) &&
          !data.bills.some((x) => x.visit === v.id),
        "Check the completed visit and its accepted limit.",
      );
    const row = append(today, "Service", b.ref + " · " + b.label, b.amount);
    data.bills.push({
      ref: b.ref,
      due: b.due,
      issued: today,
      visit: b.visit,
      lines: [{ label: b.label, row }],
      payments: [],
    });
  } else {
    const allocations =
      b.action === "verify-bank"
        ? b.allocations
        : [{ bill: b.bill, amount: b.amount }];
    if (b.action === "verify-bank") {
      requireOk(
        b.amount ===
          b.deposit + allocations.reduce((sum, x) => sum + x.amount, 0),
        "Allocate the exact amount received.",
      );
      if (report)
        requireOk(
          report.amount === b.amount,
          "Check the reported amount or mark it unmatched.",
        );
    } else
      requireOk(
        b.amount <= view.reserve - view.reserved,
        "Insufficient available reserve.",
      );
    requireOk(
      new Set(allocations.map((x) => x.bill)).size === allocations.length,
    );
    for (const x of allocations)
      requireOk(
        x.amount <= (view.bills.find((i) => i.ref === x.bill)?.balance || 0),
        "Payment exceeds the remaining balance.",
      );
    const payments = allocations.map((x) => {
      const id = append(
        b.action === "verify-bank" ? b.date : today,
        "Payment",
        x.bill +
          (b.action === "verify-bank"
            ? " · Bank transfer"
            : " · Reserve applied"),
        x.amount,
      );
      validBill(x.bill)!.payments.push(id);
      return id;
    });
    if (b.action === "verify-bank") {
      data.receipts.push({
        date: b.date,
        reference: b.reference,
        amount: b.amount,
        deposit: b.deposit,
        payments,
        report: b.report,
      });
      if (report) report.status = "Verified";
    } else data.draws.push(...payments);
  }
  const issue = issues(r.ledger.rows);
  requireOk(
    !issue && r.ledger.rows.length <= 1000,
    issue || "Ledger capacity reached.",
  );
  r.project!.deadlines = billingView(r, true)
    .bills.filter((x) => x.balance > 0)
    .map((x) => x.due);
}
