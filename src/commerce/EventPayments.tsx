import { useState, type FormEvent } from "react";
import type { ProjectView } from "./eventVisitModel";
import { displayDate, type BillLine, type BankReport } from "./eventBilling";
import { moneyAED as money, todayDubai } from "./eventLedger";
import "./event-payments.css";
type Props = {
  p: ProjectView;
  change: (b: object) => Promise<boolean>;
  download: (key: string) => Promise<void>;
  preview: boolean;
};
const fils = (s: string) => Math.round(Number(s) * 100);
const shortDay = (d: string) => displayDate(d).replace(/ 20\d\d$/, "");
const pending = (p: ProjectView) => p.billing!.bills.filter((b) => b.balance);
function Lines({ lines }: { lines: BillLine[] }) {
  return (
    <dl>
      {lines.map(({ label, amount }, i) => (
        <div key={i}>
          <dt>{label}</dt>
          <dd>{money(amount)}</dd>
        </div>
      ))}
    </dl>
  );
}
export function PaymentNotice({
  p,
  open,
}: {
  p: ProjectView;
  open: () => void;
}) {
  const bill = p.billing && pending(p)[0];
  if (!bill && !p.paused) return null;
  return (
    <div className="ep-due" role="status">
      <span>
        {p.paused
          ? "New services paused"
          : todayDubai() > bill!.due
            ? "Payment overdue"
            : "Payment pending"}
        {bill
          ? " · " +
            money(p.billing!.balance) +
            (p.paused
              ? " · Reopens after bank verification"
              : " · Due " + displayDate(bill.due))
          : " · Contact your project lead for help."}
      </span>
      {bill && <button onClick={open}>View balance →</button>}
    </div>
  );
}
function Amount({
  name,
  label,
  value,
  min = 0,
}: {
  name: string;
  label: string;
  value?: number;
  min?: number;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type="number"
        inputMode="decimal"
        min={min}
        step=".01"
        required
        defaultValue={value === undefined ? undefined : value / 100}
      />
    </label>
  );
}
function PaymentForm({
  p,
  change,
  preview,
  close,
  report,
  action,
}: { close: () => void; report?: BankReport; action: string } & Omit<
  Props,
  "download"
>) {
  const view = p.billing!;
  const open = pending(p);
  const [error, fail] = useState("");
  const bank = action === "verify-bank",
    customer = action === "transfer";
  const [purpose, choose] = useState(
    report?.purpose ?? open[0]?.ref ?? "Reserve",
  );
  const sum =
    report?.amount ??
    (purpose === "Reserve"
      ? Math.max(
          0,
          (p.terms?.reserveMinimum || 0) - view.reserve + view.reserved,
        ) || undefined
      : open.find((x) => x.ref === purpose)?.balance);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    const amount = fils(f.amount);
    const data = { action, amount, confirmed: f.confirmed === "on" };
    let send: object;
    if (bank) {
      const allocations = open
        .map((x, i) => ({ bill: x.ref, amount: fils(f["row" + i]) }))
        .filter((x) => x.amount > 0);
      const deposit = fils(f.deposit);
      if (deposit + allocations.reduce((n, x) => n + x.amount, 0) !== amount) {
        fail("Split the full amount between balances and the reserve.");
        return;
      }
      send = {
        ...data,
        date: f.date,
        reference: f.reference,
        report: report?.id,
        allocations,
        deposit,
      };
    } else
      send = customer
        ? { ...data, date: f.date, reference: f.reference, purpose: f.purpose }
        : action === "charge"
          ? {
              ...data,
              ref: f.ref,
              due: f.due,
              label: f.label,
              visit: f.visit || undefined,
            }
          : { ...data, bill: f.bill };
    if (await change(send)) close();
  }
  return (
    <form className="pay-form" onSubmit={submit}>
      <h3>
        {customer
          ? "Report a bank transfer"
          : bank
            ? "Verify a bank deposit"
            : action === "charge"
              ? "Record an agreed charge"
              : "Apply reserve"}
      </h3>
      <p>
        {customer
          ? "Use the bank details in the invoice PDF. Your balance updates after Shoaib verifies the transfer."
          : bank
            ? "Match the statement first. Only the amounts allocated below will clear a balance."
            : action === "charge"
              ? "Adds a balance to this account. This does not issue an invoice or debit a card."
              : "Only use funds approved for this work."}
      </p>
      <div className="ep-grid">
        {(bank || customer) && (
          <>
            <label>
              Transfer date
              <input
                type="date"
                name="date"
                defaultValue={report?.date || todayDubai()}
                max={todayDubai()}
                required
              />
            </label>
            <label>
              Bank transaction reference
              <input
                name="reference"
                minLength={2}
                maxLength={80}
                required
                defaultValue={report?.reference}
              />
            </label>
          </>
        )}
        <Amount
          key={purpose}
          name="amount"
          label="Amount (AED)"
          min={0.01}
          value={customer || bank ? sum : undefined}
        />
        {(customer || action === "apply-reserve") && (
          <label>
            For
            <select
              required
              name={customer ? "purpose" : "bill"}
              value={purpose}
              onChange={(e) => choose(e.target.value)}
            >
              {open.map((x) => (
                <option key={x.ref} value={x.ref}>
                  {x.ref} · {money(x.balance)}
                </option>
              ))}
              {customer && <option value="Reserve">Emergency reserve</option>}
            </select>
          </label>
        )}
        {customer && purpose === "Reserve" && (
          <p>
            Enter the actual top-up sent. This is separate from invoice
            payments.
          </p>
        )}
        {bank && (
          <>
            {open.map((x, i) => (
              <Amount
                key={x.ref}
                label={"Apply to " + x.ref + " · " + money(x.balance) + " due"}
                name={"row" + i}
                value={purpose === x.ref ? Math.min(x.balance, sum ?? 0) : 0}
              />
            ))}
            <Amount
              name="deposit"
              label="Add to reserve (AED)"
              value={purpose === "Reserve" ? sum : 0}
            />
          </>
        )}
        {action === "charge" && (
          <>
            <label>
              Unique charge reference
              <input name="ref" minLength={2} maxLength={80} required />
            </label>
            <label>
              Service description
              <input name="label" required minLength={2} maxLength={160} />
            </label>
            <label>
              Due date
              <input type="date" name="due" min={todayDubai()} required />
            </label>
            <label>
              Work
              <select name="visit">
                <option value="">Separate agreed service</option>
                {p.visits
                  .filter((v) => v.status === "Completed")
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.start.replace("T", " ")} · {v.kind}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
      </div>
      {!customer && (
        <label>
          <input type="checkbox" required name="confirmed" />{" "}
          {bank
            ? "I verified receipt and checked the allocation."
            : "I have approval for this amount."}
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="ep-tools">
        <button disabled={preview} className="ep-primary">
          {customer
            ? "Report transfer"
            : bank
              ? "Confirm receipt"
              : action === "charge"
                ? "Post charge"
                : "Apply funds"}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
export function EventPayments({ p, change, download, preview }: Props) {
  const view = p.billing!,
    open = pending(p),
    first = open[0] || view.bills[0],
    pkg = view.package;
  const [form, set] = useState<{ action: string; report?: BankReport }>();
  const [done, say] = useState("");
  const start = (action: string, report?: BankReport) => {
    say("");
    set({ action, report });
  };
  const submit = async (b: object) => {
    const ok = await change(b);
    if (ok)
      say(
        p.owner
          ? "Account updated."
          : "Transfer reported. We’ll confirm it here after verification.",
      );
    return ok;
  };
  const invoiceKey = view.bills.find((x) => x.pdf)?.pdf;
  const state = !view.balance
    ? "Paid"
    : p.paused
      ? "Services paused"
      : todayDubai() > first.due
        ? "Overdue"
        : "Payment due";
  const waiting = view.reports.filter((x) => x.status === "Checking");
  return (
    <div className="ep-pay">
      <section className="pay-head">
        <div className="ep-between">
          <span className="pay-kicker">ACCOUNT BALANCE</span>
          <span className={view.balance ? "pay-pending" : "ep-tag"}>
            {state}
          </span>
        </div>
        <div className="pay-value">{money(view.balance)}</div>
        <p>
          {open.length > 1
            ? open.length +
              " open balances · Earliest due " +
              displayDate(first.due)
            : open.length
              ? first.ref + " · Due " + displayDate(first.due)
              : "All verified payments applied"}
        </p>
        <div className="ep-tools">
          {invoiceKey && (
            <button
              className="ep-primary"
              onClick={() => void download(invoiceKey)}
            >
              Invoice & bank details ↓
            </button>
          )}
          {!p.staff && (
            <button onClick={() => start("transfer")}>Report transfer</button>
          )}
          {p.owner && (
            <>
              <button onClick={() => start("verify-bank")}>
                Verify deposit
              </button>
              <button onClick={() => start("charge")}>Record charge</button>
              {view.reserve > 0 && open.length > 0 && (
                <button onClick={() => start("apply-reserve")}>
                  Apply reserve
                </button>
              )}
            </>
          )}
        </div>
        {view.balance > 0 && (
          <p className="pay-note">
            {p.paused
              ? "You can still access records and report a transfer. New services resume after the outstanding balance is verified."
              : "Bank transfer only. Please include the reference. Unpaid balances pause new services on " +
                displayDate(first.pause) +
                " at 00:00 Dubai time."}
          </p>
        )}
      </section>
      {waiting.map((x) => (
        <div className="ep-due" key={x.id}>
          <span>
            Awaiting verification · {money(x.amount)} · {x.purpose} ·{" "}
            {shortDay(x.date)} {x.reference}
          </span>
          {p.owner && (
            <div>
              <button onClick={() => start("verify-bank", x)}>Review</button>{" "}
              <button
                onClick={() => {
                  if (confirm("Mark this reported payment as unmatched?"))
                    void submit({ action: "unmatched", report: x.id });
                }}
              >
                Not matched
              </button>
            </div>
          )}
        </div>
      ))}
      {done && <p role="status">{done}</p>}
      {form && (
        <PaymentForm
          key={form.action + (form.report?.id || "") + p.version}
          {...form}
          p={p}
          change={submit}
          close={() => set(undefined)}
          preview={preview}
        />
      )}
      <div className="pay-body">
        <div>
          {view.bills.map((x) => (
            <section className="pay-block" key={x.ref}>
              <div className="ep-between">
                <h3>{x.ref}</h3>
                <small>
                  {x.balance ? "Due " + displayDate(x.due) : "Paid in full"}
                </small>
              </div>
              <Lines
                lines={[
                  {
                    label: x.pdf ? "Invoice total" : "Agreed charge",
                    amount: x.total,
                  },
                  { label: "Payments applied", amount: x.paid },
                ]}
              />
              <div className="pay-total">
                <span>Remaining</span>
                <b>{money(x.balance)}</b>
              </div>
              <details>
                <summary>Itemised services · {x.lines.length}</summary>
                <Lines lines={x.lines} />
              </details>
            </section>
          ))}
        </div>
        <div>
          <details className="pay-block">
            <summary>Payments · {view.history.length}</summary>
            <Lines
              lines={view.history.map((x) => ({
                label: shortDay(x.date) + " · " + x.label,
                amount: x.amount,
              }))}
            />
            {view.reports
              .filter((r) => r.status === "Unmatched")
              .map((x) => (
                <p key={x.id}>
                  Unmatched · {x.purpose} · {money(x.amount)} ·{" "}
                  {displayDate(x.date)}. Please check your transfer reference.
                </p>
              ))}
          </details>
          <details className="pay-block">
            <summary>
              Support package <span className="ep-tag">Paid</span>
            </summary>
            <p>
              {pkg.ref} · {money(pkg.amount)}
            </p>
            <Lines lines={pkg.lines} />
            <p>{pkg.terms}</p>
            <button
              onClick={() =>
                void download(p.documents.find((d) => d.kind === "Quote")!.key)
              }
            >
              View quotation ↓
            </button>
          </details>
          <details className="pay-block">
            <summary>
              Emergency reserve <span>{money(view.reserve)}</span>
            </summary>
            <p>
              Separate from your balance. A short-notice request holds its
              maximum estimate until the work is verified.{" "}
              {p.terms && (
                <>
                  Keep at least {money(p.terms.reserveMinimum)} available or the
                  full estimate limit if higher. Replenish after use. Scheduled
                  and overnight requests do not require a reserve.
                </>
              )}
            </p>
            <Lines
              lines={[
                { label: "Committed", amount: view.reserved },
                { label: "Available", amount: view.reserve - view.reserved },
              ]}
            />
          </details>
        </div>
      </div>
    </div>
  );
}
