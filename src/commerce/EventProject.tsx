import { GalleryCover, GalleryGrid, GalleryViewer } from "./EventGallery";
import { useState, useEffect, useCallback, type FormEvent } from "react";
import { EventPayments, PaymentNotice } from "./EventPayments";
import { supabase } from "../lib/supabase";
import { api } from "./api";
import { hours, moneyAED, todayDubai } from "./eventLedger";
import { monthGrid, monthBounds, shiftDay } from "./consultation";
import {
  active,
  visitPrice,
  termsKey,
  allowed,
  estimate,
  kinds,
  localTime,
  notice,
  stamp,
  usable,
  type VisitKind,
  type Visit,
  type ProjectView,
  type Part,
  type Work,
} from "./eventVisitModel";
import "./event-project.css";

type Change = (data: object) => Promise<boolean>;
type Form = FormEvent<HTMLFormElement>;
const fields = (e: Form) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
const fmt = (s: string) => s.replace("T", " ");
const stampText = (s: string) =>
  s.length === 10 ? s : fmt(localTime(Date.parse(s)));
const cents = (n: string) => Math.round(Number(n) * 100);

export function AssignedEvents({ onList }: { onList: (n: number) => void }) {
  const [projects, list] = useState<{ id: string; title: string }[]>([]);
  const [failed, fail] = useState(false);
  const [retry, reload] = useState(0);
  useEffect(() => {
    let mounted = true;
    api<typeof projects>("event-project", { action: "list" })
      .then((rows) => {
        if (mounted) {
          list(rows);
          onList(rows.length);
          fail(false);
        }
      })
      .catch(() => {
        if (mounted) fail(true);
      });
    return () => {
      mounted = false;
    };
  }, [retry, onList]);
  if (failed)
    return (
      <button className="small-button" onClick={() => reload(retry + 1)}>
        Retry event projects
      </button>
    );
  return (
    <>
      <RequestAccess />
      {projects.map((p) => (
        <EventProject key={p.id} id={p.id} />
      ))}
    </>
  );
}

function Schedule({
  p,
  change,
  replace,
  close,
  preview,
  suggestion,
}: {
  preview: boolean;
  suggestion?: ProjectView["suggestions"][number];
  p: ProjectView;
  change: Change;
  replace?: Visit;
  close: () => void;
}) {
  const r = p.rates!,
    first =
      suggestion?.start.slice(0, 10) ??
      [shiftDay(todayDubai(), 1), r.start].sort()[1];
  const [kind, setKind] = useState<VisitKind>(replace?.kind ?? kinds[0]);
  const [minutes, duration] = useState(
    replace?.minutes ??
      suggestion?.minutes ??
      Math.min(r.max, Math.max(60, r.min)),
  );
  const [short, urgent] = useState(false);
  const terms = p.terms;
  const path = short ? "short" : "standard";
  const [limit, extra] = useState(replace?.limit ?? 0);
  const [month, go] = useState(first.slice(0, 7));
  const [day, pick] = useState(first),
    [time, select] = useState(suggestion?.start.slice(11) ?? "");
  const blocks = [
    ...p.busy,
    ...p.visits
      .filter((v) => active(v) && v.id !== replace?.id)
      .map((v) => ({ start: v.start, minutes: v.minutes + v.limit })),
  ];
  const available = (d: string) =>
    Array.from({ length: Math.ceil((r.close - r.open) / 30) }, (_, i) =>
      clock(r.open + i * 30),
    ).filter(
      (t) =>
        minutes >= r.min &&
        limit >= 0 &&
        allowed(
          r,
          { start: d + "T" + t, minutes: minutes + limit },
          Date.now(),
          blocks,
          path,
        ),
    );
  const times = available(day);
  const canUse = usable(p.visits, replace?.id);
  const start = day + "T" + time;
  const price = (n: number) =>
    terms && time
      ? visitPrice(r, terms, kind, { start, minutes: n }, canUse, Date.now())
      : {
          ...estimate(r, kind, n, canUse),
          rush: 0,
          outside: 0,
          overnight: false,
        };
  const q = price(minutes),
    maximum = price(minutes + limit),
    max = maximum.estimate;
  const policy = terms && termsKey(r, terms);
  const reserveNeeded =
    time && terms && short && !q.overnight
      ? Math.max(terms.reserveMinimum, max)
      : 0;
  const shortfall = p.billing
    ? Math.max(0, reserveNeeded - (p.billing.reserve - p.billing.reserved))
    : 0;

  function move(n: number) {
    go(monthBounds(month, n).month);
    pick("");
    select("");
  }
  async function submit(e: Form) {
    const data = fields(e);
    if (!times.includes(time) || shortfall > 0) return;
    if (
      await change({
        action: "request",
        replace: replace?.id,
        suggestion: suggestion?.id,
        kind,
        start: day + "T" + time,
        minutes,
        limit,
        credit: q.credit,
        estimate: q.estimate,
        policy,
        path,
        accept: terms ? data.agreed === "on" : undefined,
        limitFils: max,
        ...data,
      })
    )
      close();
  }
  return (
    <form onSubmit={submit} className="ep-box">
      <h3>
        {replace ? "Reschedule request" : "Request a visit or extra time"}
      </h3>
      {terms && (
        <div className="ep-tools">
          {["Book ahead", "Short notice"].map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={short === !!i}
              onClick={() => {
                const day = i ? [todayDubai(), r.start].sort()[1] : first;
                urgent(!!i);
                pick(day);
                select("");
                go(day.slice(0, 7));
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <p>
        Dubai time ·{" "}
        {short
          ? "Within 24 hours. Tell us your target arrival time. Shoaib must confirm availability."
          : "Book, move or cancel at least 24 hours ahead. We’ll confirm availability."}
      </p>
      {terms && (
        <p>
          Standard hours {clock(terms.from)}–{clock(terms.until)} ·{" "}
          {moneyAED(terms.outside)} once if work extends outside these hours.
          {short && (
            <>
              {" "}
              A target within one hour adds {moneyAED(terms.rush)}. Your
              verified reserve must cover the limit, with a minimum of{" "}
              {moneyAED(terms.reserveMinimum)}. Requests after{" "}
              {clock(terms.until)} for tomorrow before noon need neither a
              reserve nor a rush fee.
            </>
          )}
        </p>
      )}
      <div className="ep-grid">
        <label>
          Service
          <select
            disabled={!!replace}
            value={kind}
            onChange={(e) => setKind(e.target.value as VisitKind)}
          >
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Expected minutes
          <input
            type="number"
            required
            min={r.min}
            max={r.max}
            value={minutes || ""}
            onChange={(e) => duration(Number(e.target.value))}
          />
        </label>
        <label>
          Extra minutes allowed
          <input
            type="number"
            min="0"
            max={Math.max(0, r.max - minutes)}
            required
            value={limit}
            onChange={(e) => extra(Number(e.target.value))}
          />
        </label>
      </div>
      <p>
        {r.min}–{r.max} minutes including any extension. Enter 0 extra minutes
        to stop at the requested duration.
      </p>
      <div className="ep-columns">
        <div>
          <div className="ep-between">
            <button
              type="button"
              aria-label="Previous month"
              disabled={month <= (short ? todayDubai() : first).slice(0, 7)}
              onClick={() => move(-1)}
            >
              ‹
            </button>
            <strong>
              {new Date(month + "-01T12:00:00Z").toLocaleString("en-GB", {
                month: "long",
                year: "numeric",
              })}
            </strong>
            <button
              type="button"
              aria-label="Next month"
              disabled={
                month >= (short ? shiftDay(todayDubai(), 1) : r.end).slice(0, 7)
              }
              onClick={() => move(1)}
            >
              ›
            </button>
          </div>
          <div className="ep-days">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d}>{d}</span>
            ))}
            {monthGrid(month).map((d) =>
              d.inMonth ? (
                <button
                  type="button"
                  key={d.day}
                  disabled={!available(d.day).length}
                  aria-label={d.day}
                  aria-pressed={day === d.day}
                  onClick={() => {
                    pick(d.day);
                    select("");
                  }}
                >
                  {Number(d.day.slice(-2))}
                </button>
              ) : (
                <span key={d.day} />
              ),
            )}
          </div>
        </div>
        <div>
          <strong>{day || "Choose a date"}</strong>
          <div className="ep-tools">
            {day &&
              times.map((t) => (
                <button
                  type="button"
                  key={t}
                  aria-pressed={t === time}
                  onClick={() => select(t)}
                >
                  {t}
                </button>
              ))}
          </div>
          {day && !times.length && (
            <p>
              {short
                ? "No open times for this duration in the next 24 hours on this date. Try another day, a shorter visit or Book ahead."
                : "Choose another date or a shorter visit."}
            </p>
          )}
        </div>
      </div>
      <datalist id={"sites-" + p.id}>
        {p.locations.map((site) => (
          <option key={site.name} value={site.name} />
        ))}
      </datalist>
      <label>
        Location
        <input
          list={"sites-" + p.id}
          name="location"
          maxLength={180}
          defaultValue={replace?.location ?? suggestion?.location}
          required
        />
      </label>
      <label>
        What do you need? Share operational details only.
        <textarea
          name="purpose"
          maxLength={420}
          defaultValue={replace?.purpose ?? suggestion?.purpose}
          required
        />
      </label>
      <div className="ep-price">
        {!time ? (
          <strong>Choose a start time to see your estimate.</strong>
        ) : (
          <>
            <strong>
              Estimate {moneyAED(q.estimate)} · Limit {moneyAED(max)}
            </strong>
            {short && !q.overnight && terms && (
              <p>
                Available reserve needed · {moneyAED(reserveNeeded)}. We hold{" "}
                {moneyAED(max)}, deduct only verified work and release the rest.
                Top back up to {moneyAED(terms.reserveMinimum)} before your next
                urgent request.
              </p>
            )}
            {shortfall > 0 && (
              <p role="status">
                A further {moneyAED(shortfall)} needs bank verification. Report
                a top-up in Billing &amp; payments or choose Book ahead.
              </p>
            )}
            {q.overnight && (
              <p>Next morning · No rush fee or reserve required.</p>
            )}
            {q.rush > 0 && (
              <p>
                Includes {moneyAED(q.rush)} for the one-hour arrival target.
              </p>
            )}
            {q.outside > 0 ? (
              <p>Includes {moneyAED(q.outside)} for outside hours.</p>
            ) : (
              maximum.outside > 0 && (
                <p>
                  The limit includes {moneyAED(maximum.outside)} only if the
                  extension runs outside standard hours.
                </p>
              )
            )}
          </>
        )}
        <p>
          {q.credit
            ? "First 60 minutes included. This request reserves the remaining visit."
            : kind === "Extra hours"
              ? "Additional time only."
              : moneyAED(r.first) + " for the first hour."}{" "}
          Extra time at {moneyAED(r.extra)} per hour, calculated by the minute.
          Any separate costs require approval. No automatic charges.
        </p>
        {replace && (
          <p>
            Submitting releases the previous time. The new time needs
            confirmation.
          </p>
        )}
        {terms && time && (
          <label className="ep-consent">
            <input
              key={[policy, start, kind, minutes, limit, q.estimate, max].join(
                "/",
              )}
              name="agreed"
              required
              type="checkbox"
            />
            <span>
              I accept the estimate and limit above.{" "}
              {short
                ? "I understand this request is subject to approval and the arrival time is not guaranteed."
                : "I’ll give 24 hours’ notice for changes or cancellation."}{" "}
              New services pause if an invoice remains unpaid for seven full
              days after its due date.
            </span>
          </label>
        )}
        <button
          className="ep-primary"
          disabled={preview || !time || !times.includes(time) || shortfall > 0}
        >
          {replace ? "Request new time" : "Submit request"}{" "}
          {time && times.includes(time) ? day + " · " + time : ""}
        </button>{" "}
        <button type="button" onClick={close}>
          Back
        </button>
      </div>
    </form>
  );
}
function VisitCard({
  p,
  v,
  change,
  move,
}: {
  p: ProjectView;
  v: Visit;
  change: Change;
  move: () => void;
}) {
  const canChange =
    p.lead && active(v) && stamp(v.start) >= Date.now() + notice;
  const [actual, setActual] = useState("");
  const [message, setMessage] = useState(""),
    [eta, setEta] = useState("");
  const set = (status: string) =>
    void change({
      action: "status",
      status,
      visit: v.id,
      message,
      eta: status === "ETA" ? eta : undefined,
      ...(status === "Completed" && v.consent?.held
        ? { actual: cents(actual), verified: true }
        : {}),
    }).then((ok) => {
      if (ok) setMessage("");
    });
  return (
    <article className="ep-box">
      <div className="ep-between">
        <h3>
          {v.short ? "Short notice · " : ""}
          {v.kind} · {fmt(v.start)}
        </h3>
        <b className="ep-tag">
          {v.status === "Seen" ? "Seen by Shoaib" : v.status}
        </b>
      </div>
      {p.staff && (
        <small>
          Requested by{" "}
          {
            p.audit?.find((x) => x.action === "request" && x.target === v.id)
              ?.by
          }
        </small>
      )}
      <p>
        {v.location} · {hours(v.minutes)} · Extension limit {v.limit} min
      </p>
      <strong>{v.purpose}</strong>
      {v.estimate !== undefined && (
        <p>
          Estimate {moneyAED(v.estimate)}{" "}
          {v.limitFils !== undefined && " · Limit " + moneyAED(v.limitFils)}{" "}
          {v.credit && " · Includes one prepaid visit"}
        </p>
      )}
      {v.settled !== undefined && (
        <p>Applied from reserve · {moneyAED(v.settled)}</p>
      )}
      {p.staff && v.consent && (
        <details>
          <summary>Accepted terms · {stampText(v.consent.at)}</summary>
          <p>
            First hour {moneyAED(v.consent.first)} · Additional hour{" "}
            {moneyAED(v.consent.extra)} · Outside hours{" "}
            {moneyAED(v.consent.outside)} · Rush {moneyAED(v.consent.rush)} ·
            Reserved {moneyAED(v.consent.held)}
          </p>
        </details>
      )}
      {p.paused && v.status === "Accepted" && (
        <div role="status" className="ep-due">
          {p.staff
            ? "Dispatch paused. Do not attend until payment has been verified."
            : p.finance
              ? "Visit paused until payment is verified."
              : "Visit paused. Please contact the project lead."}
        </div>
      )}
      {v.eta && !(p.paused && v.status === "Accepted") && (
        <p>Arrival estimate · {fmt(v.eta)}</p>
      )}
      {v.history.map((x, i) => (
        <div className="ep-item" key={i}>
          <small>{stampText(x.at)}</small> {x.event}
        </div>
      ))}
      {canChange && (
        <div className="ep-tools">
          {!p.paused && <button onClick={move}>Reschedule</button>}
          <button
            onClick={() =>
              confirm("Cancel this request and release its time?") &&
              void change({ action: "cancel", visit: v.id })
            }
          >
            Cancel request
          </button>
        </div>
      )}
      {p.staff &&
        active(v) &&
        (!v.short || p.owner || v.status === "Accepted") && (
          <div className="ep-tools">
            {p.owner && v.short && stamp(v.start) > Date.now() && (
              <button
                onClick={() =>
                  confirm(
                    "Cancel this short-notice request and release the reserve?",
                  ) && void change({ action: "cancel", visit: v.id })
                }
              >
                Cancel urgent request
              </button>
            )}
            <input
              value={message}
              aria-label="Client update"
              placeholder="Optional client update"
              maxLength={250}
              onChange={(e) => setMessage(e.target.value)}
            />
            {v.status === "Received" && p.owner && (
              <button onClick={() => set("Seen")}>Mark seen by Shoaib</button>
            )}
            {v.status === "Seen" && !p.paused && (
              <button className="ep-primary" onClick={() => set("Accepted")}>
                Accept
              </button>
            )}
            {v.status === "Accepted" && p.paused ? null : v.status !==
              "Accepted" ? (
              <button onClick={() => set("Declined")}>Decline</button>
            ) : (
              <>
                <input
                  type="datetime-local"
                  aria-label="Arrival in Dubai"
                  value={eta}
                  onChange={(e) => setEta(e.target.value)}
                />
                <button disabled={!eta} onClick={() => set("ETA")}>
                  Update ETA
                </button>
                {v.consent?.held ? (
                  <>
                    {p.owner && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (
                            confirm(
                              "Confirm actual charges of " +
                                moneyAED(cents(actual)) +
                                " from reserve? This completes the visit and releases the rest.",
                            )
                          )
                            set("Completed");
                        }}
                      >
                        <label>
                          Verified actual charge in AED · Max{" "}
                          {moneyAED(v.consent.held)}
                          <input
                            required
                            type="number"
                            min="0"
                            max={v.consent.held / 100}
                            step=".01"
                            value={actual}
                            onChange={(e) => setActual(e.target.value)}
                          />
                        </label>
                        <button disabled={stamp(v.start) > Date.now()}>
                          Complete & settle
                        </button>
                      </form>
                    )}
                  </>
                ) : (
                  <button
                    disabled={stamp(v.start) > Date.now()}
                    onClick={() =>
                      confirm(
                        "Complete this visit? Record actual time separately.",
                      ) && set("Completed")
                    }
                  >
                    Complete visit
                  </button>
                )}
              </>
            )}
          </div>
        )}
    </article>
  );
}
function Inventory({ p, change }: { p: ProjectView; change: Change }) {
  const [query, filter] = useState("");
  const [part, edit] = useState<Part>();
  async function save(e: Form) {
    if (await change({ ...fields(e), action: "part", part: part?.id || "" }))
      edit(undefined);
  }
  return (
    <>
      <h3>Handover inventory · {p.inventory.length}</h3>
      <p>{p.inventoryNote}</p>
      <div className="ep-tools">
        <input
          type="search"
          placeholder="Find a part or category"
          aria-label="Find a part"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        {p.staff && (
          <button
            onClick={() =>
              edit({
                id: "",
                name: "",
                qty: "",
                status: "Pending",
                detail: "",
                asOf: "",
                category: "",
              })
            }
          >
            Add item
          </button>
        )}
      </div>
      {p.inventory
        .filter((i) =>
          [i.name, i.category, i.status, i.detail]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .map((i) => (
          <div key={i.id} className="ep-item">
            <div>
              <small>
                {i.category} · {i.asOf}
              </small>
              <br />
              <strong>{i.name}</strong>
              <div>{i.detail}</div>
            </div>
            <div>
              <strong>{i.qty}</strong>
              <br />
              {i.status}{" "}
              {p.staff && <button onClick={() => edit(i)}>Update</button>}
            </div>
          </div>
        ))}
      {part && (
        <dialog
          open
          ref={(d) => {
            if (d && !d.matches(":modal")) {
              d.close();
              d.showModal();
            }
          }}
          onCancel={() => edit(undefined)}
        >
          <form onSubmit={save}>
            <h3>Update handover item</h3>
            <label>
              Part
              <input required name="name" defaultValue={part.name} />
            </label>
            <label>
              Quantity with units
              <input required name="qty" defaultValue={part.qty} />
            </label>
            <label>
              Transfer status
              <input required name="status" defaultValue={part.status} />
            </label>
            <label>
              Details
              <textarea
                maxLength={350}
                name="detail"
                defaultValue={part.detail}
              />
            </label>
            <button className="ep-primary">Save item</button>{" "}
            <button type="button" onClick={() => edit(undefined)}>
              Cancel
            </button>
          </form>
        </dialog>
      )}
    </>
  );
}
function WorkEditor({ w, change }: { w?: Work; change: Change }) {
  async function save(e: Form) {
    const f = fields(e),
      form = e.currentTarget;
    if (
      await change({
        ...f,
        action: "work",
        row: w?.row,
        included: +f.included,
        billable: +f.billable,
      })
    ) {
      form.reset();
      form.closest("details")!.open = false;
    }
  }
  return (
    <details>
      <summary>{w ? "Adjust time" : "Log actual work"}</summary>
      <form onSubmit={save} className="ep-box">
        <div className="ep-grid">
          <label>
            Dubai date
            <input
              required
              type="date"
              name="date"
              defaultValue={w?.date || todayDubai()}
            />
          </label>
          <label>
            From
            <input name="start" type="time" required defaultValue={w?.start} />
          </label>
          <label>
            Until
            <input name="end" type="time" required defaultValue={w?.end} />
          </label>
          <label>
            Service
            <input required name="service" defaultValue={w?.service} />
          </label>
          <label>
            Location
            <input required name="location" defaultValue={w?.location} />
          </label>
          <label>
            Included minutes
            <input
              required
              type="number"
              min="0"
              name="included"
              defaultValue={w?.included || 0}
            />
          </label>
          <label>
            Billable minutes
            <input
              required
              type="number"
              min="0"
              name="billable"
              defaultValue={w?.billable || 0}
            />
          </label>
        </div>
        <label>
          Client-visible work details
          <textarea
            name="detail"
            required
            maxLength={420}
            defaultValue={w?.detail}
          />
        </label>
        <p>Updates the time log only. No invoice or payment will be created.</p>
        <button className="ep-primary">Save time</button>
      </form>
    </details>
  );
}
function Access({ p, change }: { p: ProjectView; change: Change }) {
  const r = p.rates!;
  const [allowReminders, setAllowReminders] = useState(false);
  function grant(e: Form) {
    const f = fields(e);
    if (
      confirm(
        "Grant this verified account access with the selected permissions?",
      )
    )
      void change({
        action: "grant",
        email: f.email.trim(),
        lead: !!f.lead,
        finance: !!f.finance,
        reminders: !!f.reminders,
      });
  }
  function rates(e: Form) {
    const f = fields(e);
    const minute = (s: string) =>
      Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
    void change({
      action: "rates",
      start: f.start,
      end: f.end,
      first: cents(f.first),
      extra: cents(f.extra),
      min: +f.min,
      max: +f.max,
      open: minute(f.open),
      close: minute(f.close),
    });
  }
  return (
    <>
      <h3>Individual access</h3>
      <p>
        Only verified accounts can be added. Everyone can see the project log,
        visit history and handover list. Leads can schedule and see estimates.
        Billing includes financial documents and bank transfer reports. For full
        client access, select both roles. Leave both clear for operations only.
        Saving an existing address replaces its permissions.
      </p>
      {!p.members?.length && <strong>Staff only · No client access</strong>}
      {p.members?.map((m) => (
        <div key={m.id} className="ep-between">
          <span>
            {m.email} · Operations {m.lead && " · Lead"}{" "}
            {m.finance && " · Billing"}
            {m.remindersApproved && " · Email reminders on"}
          </span>
          <button
            onClick={() =>
              confirm("Remove this account’s access?") &&
              void change({ action: "revoke", member: m.id })
            }
          >
            Revoke
          </button>
        </div>
      ))}
      <form className="ep-tools" onSubmit={grant} key={p.version}>
        <label>
          Verified account
          <input type="email" name="email" required />
        </label>
        <label>
          <input type="checkbox" name="lead" /> Scheduling lead
        </label>
        <label>
          <input
            type="checkbox"
            name="finance"
            checked={allowReminders}
            onChange={(e) => setAllowReminders(e.target.checked)}
          />{" "}
          Billing
        </label>
        {p.billing && allowReminders && (
          <label>
            <input type="checkbox" name="reminders" /> I have permission to send
            billing reminders to this billing contact.
          </label>
        )}
        <button>Save access</button>
      </form>
      <details>
        <summary>Future rates and booking window</summary>
        <form onSubmit={rates} className="ep-box">
          <div className="ep-grid">
            {(
              [
                ["first", "First hour · AED", r.first / 100],
                ["extra", "Additional hour · AED", r.extra / 100],
                ["min", "Minimum minutes", r.min],
                ["max", "Maximum minutes", r.max],
              ] as const
            ).map(([n, t, v]) => (
              <label key={n}>
                {t}
                <input
                  required
                  name={n}
                  type="number"
                  min={1}
                  step={n === "first" || n === "extra" ? 0.01 : 1}
                  defaultValue={v}
                />
              </label>
            ))}
            <label>
              Start date
              <input type="date" name="start" required defaultValue={r.start} />
            </label>
            <label>
              End date
              <input name="end" type="date" required defaultValue={r.end} />
            </label>
            <label>
              Opens
              <input
                type="time"
                required
                name="open"
                defaultValue={clock(r.open)}
              />
            </label>
            <label>
              Closes
              <input
                type="time"
                required
                name="close"
                defaultValue={clock(r.close)}
              />
            </label>
          </div>
          <button>Save future terms</button>
        </form>
      </details>
    </>
  );
}
function RequestAccess() {
  const [state, set] = useState("");
  return (
    <details className="ep-box">
      <summary>Request access to a private project</summary>
      <p>
        Use your own verified work email. Enter the project or company you work
        with. The owner reviews each account individually.
      </p>
      {state === "sent" ? (
        <p role="status">
          Access request received. Sign in here after approval.
        </p>
      ) : (
        <form
          onSubmit={async (e) => {
            const { project } = fields(e);
            set("waiting");
            try {
              await api("event-project", { action: "access", project });
              set("sent");
            } catch {
              set("failed");
            }
          }}
          className="ep-tools"
        >
          <label>
            Project or company
            <input name="project" required maxLength={120} />
          </label>
          <button className="small-button" disabled={state === "waiting"}>
            Request access
          </button>
          {state === "failed" && (
            <p role="alert">Could not submit. Try again.</p>
          )}
        </form>
      )}
    </details>
  );
}
function Inbox() {
  const [items, list] = useState<
    { id: string; email: string; at: string; project: string }[]
  >([]);
  const [err, error] = useState("");
  const refresh = useCallback(() => {
    api<typeof items>("event-project", { action: "inbox" })
      .then(list)
      .catch((e) => error(e.message));
  }, []);
  useEffect(refresh, [refresh]);
  return (
    <div className="ep-box">
      <div className="ep-between">
        <strong>Access requests · {items.length}</strong>
        <button onClick={refresh}>Refresh</button>
      </div>
      <p>
        Check the address and project with your contact. Save permissions below
        before archiving an approved request. Archive also dismisses requests
        without granting access.
      </p>
      {items.map((q) => (
        <div className="ep-item" key={q.id}>
          <span>
            {q.email} · {q.project} · {stampText(q.at)}
          </span>
          <button
            onClick={() =>
              void api("event-project", { action: "resolve", id: q.id })
                .then(refresh)
                .catch((e) => error(e.message))
            }
          >
            Archive
          </button>
        </div>
      ))}
      {err && <p role="alert">{err}</p>}
    </div>
  );
}

export function EventProject({
  id,
  onRevision,
}: {
  id: string;
  onRevision?: () => void;
}) {
  const [p, set] = useState<ProjectView>();
  const [selected, openItem] = useState("");
  const [tab, show] = useState("Overview"),
    [preview, mode] = useState("");
  const [error, fail] = useState(""),
    [saving, wait] = useState(false);
  const [schedule, edit] = useState<{
    replace?: Visit;
    suggestion?: ProjectView["suggestions"][number];
  }>();
  const load = useCallback(
    () =>
      api<ProjectView>("event-project", {
        action: "open",
        id,
        preview: preview || undefined,
      }),
    [id, preview],
  );
  useEffect(() => {
    let active = true;
    set(undefined);
    edit(undefined);
    show("Overview");
    openItem("");
    fail("");
    function refresh() {
      load()
        .then((next) => {
          if (active) {
            set((prev) => (prev && prev.version > next.version ? prev : next));
            fail("");
          }
        })
        .catch((e) => {
          if (active) {
            set(undefined);
            fail(e.message);
          }
        });
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [load]);
  async function change(data: object) {
    if (preview || !p || saving) return false;
    wait(true);
    fail("");
    try {
      const next = await api<ProjectView>("event-project", {
        ...data,
        id,
        version: p.version,
      });
      set(next);
      onRevision?.();
      return true;
    } catch (e) {
      fail((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  }
  async function download(key: string) {
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch("/api/commerce?action=event-project", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + data.session?.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "file", id, key }),
      });
      if (
        !res.ok ||
        !res.headers.get("Content-Type")?.startsWith("application/pdf")
      )
        throw Error("Document unavailable. Reload to check access.");
      const url = URL.createObjectURL(await res.blob()),
        link = document.createElement("a");
      link.href = url;
      link.download =
        (p?.documents.find((d) => d.key === key)?.title || "document") + ".pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  if (!p)
    return (
      <p role="status">
        {error || "Loading event workspace…"}{" "}
        {preview && <button onClick={() => mode("")}>Exit preview</button>}
      </p>
    );
  const queue = p.visits.filter((v) =>
    ["Received", "Seen"].includes(v.status),
  ).length;
  const done =
    p.completed +
    Number(p.visits.some((v) => v.credit && v.status === "Completed"));
  const credit = usable(p.visits)
    ? "One included visit available"
    : done === p.total
      ? "Included visits used"
      : "Included visit reserved";
  const sum = (key: "included" | "billable") =>
    hours(p.log.reduce((n, l) => n + l[key], 0));
  const options = [
    "Overview",
    "Visits",
    "Work log",
    ...(p.media ? ["Gallery"] : []),
    "Inventory",
    "Documents",
    ...(p.finance ? [p.billing ? "Billing & payments" : "Billing"] : []),
    ...(p.staff ? ["Activity"] : []),
    ...(p.owner ? ["Access"] : []),
  ];
  return (
    <section className="ep" lang="en" dir="ltr">
      {(p.owner || preview) && (
        <div className="ep-between">
          <strong>
            {preview
              ? "Read-only preview · No requests are sent"
              : "Staff workspace"}
          </strong>
          <label>
            View as{" "}
            <select
              aria-label="View as"
              value={preview}
              onChange={(e) => mode(e.target.value)}
            >
              <option value="">Staff</option>
              <option value="operations">Operations</option>
              <option value="lead">Scheduling lead</option>
              <option value="billing">Lead with billing</option>
            </select>
          </label>
        </div>
      )}
      {p.media && tab === "Overview" && (
        <GalleryCover key={p.id} p={p} show={() => show("Gallery")} />
      )}
      {p.media && selected && (
        <GalleryViewer
          p={p}
          selected={selected}
          open={openItem}
          close={() => openItem("")}
        />
      )}
      <div
        className={
          "ep-hero" +
          (p.media && tab === "Overview" ? " eg-summary" : "") +
          (tab === "Billing & payments" || tab === "Visits"
            ? " ep-compact"
            : "")
        }
      >
        {p.media && tab === "Overview" ? (
          <small>PROJECT OVERVIEW · DUBAI TIME</small>
        ) : (
          <>
            <small>PRIVATE PROJECT · DUBAI TIME</small>
            <h2>{p.title}</h2>
          </>
        )}
        <p>{p.summary}</p>
        <div className="ep-grid">
          {[
            ["Included visits", done, p.total],
            [
              "Scope complete",
              p.scope.filter((s) => s.done).length,
              p.scope.length,
            ],
          ].map(([name, n, max]) => (
            <div key={name}>
              <div className="ep-between">
                {name}
                <strong>
                  {n} / {max}
                </strong>
              </div>
              <progress value={n} max={+max} />
            </div>
          ))}
          <div>
            <strong>{credit}</strong>
            <div>
              {sum("included")} included · {sum("billable")} billable
            </div>
          </div>
        </div>
        <div className="ep-tools">
          {p.lead && !p.paused && (
            <button
              onClick={() => {
                show("Visits");
                edit({});
              }}
            >
              Request a visit
            </button>
          )}
          <button onClick={() => show("Visits")}>
            {p.staff ? queue + " requests to review" : "Visit updates"}
          </button>
          <button
            onClick={() =>
              void load()
                .then(set)
                .catch((e) => {
                  set(undefined);
                  fail(e.message);
                })
            }
          >
            Refresh
          </button>
        </div>
      </div>
      {tab === "Overview" && (
        <PaymentNotice p={p} open={() => show("Billing & payments")} />
      )}
      <div className="ep-tools">
        {options.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              show(t);
              edit(undefined);
              fail("");
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={saving}>
        {tab === "Overview" && (
          <div className="ep-columns">
            <div>
              <h3>Service scope</h3>
              {p.scope.map((s, i) => (
                <div key={i} className="ep-item">
                  <span>{s.name}</span>
                  {p.staff ? (
                    <button
                      onClick={() =>
                        void change({
                          action: "scope",
                          index: i,
                          done: !s.done,
                        })
                      }
                    >
                      {s.done ? "Reopen" : "Mark complete"}
                    </button>
                  ) : (
                    <strong>{s.done ? "✓ Complete" : "Pending"}</strong>
                  )}
                </div>
              ))}
            </div>
            <div>
              <h3>Project updates</h3>
              {p.staff && (
                <form
                  onSubmit={async (e) => {
                    const form = e.currentTarget;
                    if (await change({ ...fields(e), action: "update" }))
                      form.reset();
                  }}
                >
                  <label>
                    Update for all members
                    <textarea name="text" maxLength={420} required />
                  </label>
                  <button>Post to portal</button>
                </form>
              )}
              {p.updates.map((x, i) => (
                <div key={i} className="ep-item">
                  <small>{stampText(x.at)}</small>
                  <span>{x.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {tab === "Visits" && (
          <>
            {p.paused && (
              <PaymentNotice p={p} open={() => show("Billing & payments")} />
            )}
            {p.lead && !p.paused && !schedule && (
              <button className="ep-primary" onClick={() => edit({})}>
                Request a visit
              </button>
            )}
            {p.lead && !p.paused && schedule && (
              <Schedule
                key={schedule.replace?.id || schedule.suggestion?.id || "new"}
                p={p}
                change={preview ? async () => false : change}
                {...schedule}
                close={() => edit(undefined)}
                preview={!!preview}
              />
            )}
            {!p.staff && !p.paused && (
              <details>
                <summary>Suggest a time to the project lead</summary>
                <p>
                  This suggestion creates no reservation. A lead must review it
                  and submit a separate request.
                </p>
                <form
                  onSubmit={async (e) => {
                    const f = fields(e),
                      form = e.currentTarget;
                    if (
                      await change({
                        ...f,
                        minutes: +f.minutes,
                        action: "suggest",
                      })
                    )
                      form.reset();
                  }}
                  className="ep-grid"
                >
                  <label>
                    Dubai time
                    <input type="datetime-local" name="start" required />
                  </label>
                  <label>
                    Minutes
                    <input
                      type="number"
                      min="1"
                      max="720"
                      name="minutes"
                      defaultValue="60"
                      required
                    />
                  </label>
                  <label>
                    Location
                    <input name="location" required />
                  </label>
                  <label>
                    Purpose
                    <input name="purpose" required />
                  </label>
                  <button disabled={!!preview}>Send to lead</button>
                </form>
              </details>
            )}
            {p.suggestions.map((s) => (
              <div className="ep-box" key={s.id}>
                <strong>
                  Suggestion · {s.closed ? "Reviewed" : "Awaiting lead"}
                </strong>
                {p.staff && (
                  <small>
                    {" "}
                    · Suggested by{" "}
                    {
                      p.audit?.find(
                        (x) => x.target === s.id && x.action === "suggest",
                      )?.by
                    }
                  </small>
                )}
                <p>
                  {fmt(s.start)} · {s.minutes} min · {s.location} · {s.purpose}
                </p>
                {p.lead && !p.paused && !s.closed && (
                  <>
                    <button onClick={() => edit({ suggestion: s })}>
                      Review estimate
                    </button>{" "}
                    <button
                      disabled={!!preview}
                      onClick={() =>
                        void change({ action: "dismiss", suggestion: s.id })
                      }
                    >
                      Dismiss
                    </button>
                  </>
                )}
              </div>
            ))}
            {!p.visits.length && !schedule && (
              <p>
                No requests yet. Confirmations and arrival updates will appear
                here.
              </p>
            )}
            {p.visits.map((v) => (
              <VisitCard
                key={v.id}
                v={v}
                p={p}
                change={change}
                move={() => edit({ replace: v })}
              />
            ))}
          </>
        )}
        {tab === "Gallery" && p.media && <GalleryGrid p={p} open={openItem} />}
        {tab === "Work log" && (
          <>
            <div className="ep-tools">
              {p.locations.map((x) => (
                <b key={x.name} className="ep-tag">
                  {x.name} × {x.visits}
                </b>
              ))}
            </div>
            {p.staff && <WorkEditor change={change} />}
            {[...p.log]
              .sort((a, b) =>
                (b.date + b.start).localeCompare(a.date + a.start),
              )
              .map((w) => (
                <div className="ep-box" key={w.row}>
                  <small>
                    {w.date} · {w.start} –{" "}
                    {w.until && w.until !== w.date ? w.until : ""} {w.end} ·{" "}
                    {w.location}
                  </small>
                  <h3>{w.service}</h3>
                  <p>{w.detail}</p>
                  <strong>
                    {hours(w.included)} included · {hours(w.billable)} billable
                  </strong>
                  {!!w.excluded && " · " + w.excluded + " min excluded"}
                  {p.media && <GalleryGrid p={p} row={w.row} open={openItem} />}
                  {p.staff && !w.opening && (
                    <WorkEditor w={w} change={change} />
                  )}
                </div>
              ))}
          </>
        )}
        {tab === "Inventory" && <Inventory p={p} change={change} />}
        {tab === "Documents" &&
          p.documents.map((d) => (
            <div key={d.key} className="ep-item">
              <div>
                <small>{d.kind} · PDF</small>
                <br />
                {d.title}
              </div>
              <button onClick={() => void download(d.key)}>Download PDF</button>
            </div>
          ))}
        {tab === "Billing & payments" && p.finance && p.billing && (
          <EventPayments
            p={p}
            preview={!!preview}
            change={change}
            download={download}
          />
        )}
        {tab === "Billing" &&
          p.finance &&
          p.financial.map((line, i) => (
            <div className="ep-box" key={i} style={{ whiteSpace: "pre-line" }}>
              {line}
            </div>
          ))}
        {tab === "Activity" &&
          p.staff &&
          p.audit?.map((x, i) => (
            <div className="ep-item" key={i}>
              <small>{stampText(x.at)}</small>
              <span>
                {x.by} · {x.action} · {x.target}
              </span>
            </div>
          ))}
        {tab === "Access" && p.owner && (
          <>
            <Inbox />
            <Access key={p.version} p={p} change={change} />
          </>
        )}
      </fieldset>
    </section>
  );
}
