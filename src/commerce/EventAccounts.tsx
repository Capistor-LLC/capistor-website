import {EventProject} from "./EventProject";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import { supabase } from "../lib/supabase";
import { Timeline } from "./EventReport";
import EventInvoice from "./EventInvoice";
import {
  type RecordView,
  type Report,
  type Entry,
  type Profile,
  type Ledger,
  type Kind,
  statement,
  clientReport,
  issues,
  kinds,
  todayDubai,
  suggest,
  duration,
  hours,
  timed,
  moneyAED,
} from "./eventLedger";
import "./events.css";

type Account = { id: string; name: string };
const empty: Profile = {
  client: "",
  project: "",
  ref: "",
  bank: "",
  notes: "",
  contact: "",
  first: 0,
  extra: 0,
  remote: 0,
};
const post = <T,>(body: unknown) => api<T>("event-ledger", body);
const field = (form: FormData, key: string) =>
  String(form.get(key) || "").trim();
const fils = (form: FormData, key: string) =>
  Math.round(Number(field(form, key)) * 100);
function ProfileForm({ p, save }: { p: Profile; save: (p: Profile) => void }) {
  return (
    <form
      className="ev-grid"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save({
          client: field(f, "client"),
          project: field(f, "project"),
          ref: field(f, "ref"),
          contact: field(f, "contact"),
          notes: field(f, "notes"),
          bank: field(f, "bank"),
          first: fils(f, "first"),
          extra: fils(f, "extra"),
          remote: fils(f, "remote"),
          sourcing: fils(f, "sourcing"),
        });
      }}
    >
      <label>
        Company
        <input name="client" required maxLength={160} defaultValue={p.client} />
      </label>
      <label>
        Project / venue
        <input
          name="project"
          required
          maxLength={160}
          defaultValue={p.project}
        />
      </label>
      <label>
        Quotation reference
        <input name="ref" defaultValue={p.ref} />
      </label>
      <label>
        Contact details · private
        <textarea name="contact" defaultValue={p.contact} />
      </label>
      <label>
        Bank details · invoices only
        <textarea name="bank" defaultValue={p.bank} />
      </label>
      <label>
        Internal notes
        <textarea name="notes" defaultValue={p.notes} />
      </label>
      {(["first", "extra", "remote", "sourcing"] as const).map((k, i) => (
        <label key={k}>
          {
            [
              "First hour per visit",
              "Additional hour",
              "Remote hour",
              "Parts sourcing per hour",
            ][i]
          }{" "}
          · AED
          <input
            type="number"
            name={k}
            step=".01"
            min="0"
            defaultValue={(p[k] ?? 0) / 100}
          />
        </label>
      ))}
      <button className="ev-primary">Save account</button>
    </form>
  );
}
function Editor({
  p,
  row,
  save,
  cancel,
}: {
  p: Profile;
  row: Entry;
  save: (r: Entry) => void;
  cancel: () => void;
}) {
  const [e, set] = useState(row);
  const rate = suggest(e, p);
  const [applied, mark] = useState<number | null>(null);
  const stale = applied !== null && applied !== rate;
  function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    save({
      ...e,
      date: field(f, "date"),
      text: field(f, "text"),
      cost: fils(f, "cost"),
      amount: fils(f, "amount"),
      visible: f.has("visible"),
    });
  }
  return (
    <form className="ev-grid" onSubmit={submit}>
      <label>
        Activity
        <select
          value={e.kind}
          onChange={(ev) => set({ ...e, kind: ev.target.value as Kind })}
        >
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        Dubai date
        <input type="date" required name="date" defaultValue={e.date} />
      </label>
      <label>
        Start
        <input
          type="time"
          value={e.start}
          onChange={(ev) => set({ ...e, start: ev.target.value })}
        />
      </label>
      <label>
        End · 24:00 for midnight
        <input
          placeholder="HH:MM"
          pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00"
          value={e.end}
          onChange={(ev) => set({ ...e, end: ev.target.value })}
        />
      </label>
      <label className="ev-wide">
        Description or result
        <textarea required name="text" maxLength={900} defaultValue={e.text} />
      </label>
      <label>
        Internal cost · AED
        <input
          type="number"
          min="0"
          name="cost"
          step=".01"
          defaultValue={e.cost / 100}
        />
      </label>
      <label>
        Client amount · AED
        <input
          type="number"
          min="0"
          name="amount"
          step=".01"
          onChange={() => mark(null)}
          defaultValue={e.amount / 100}
        />
      </label>
      <label>
        Billing
        <select
          value={e.state}
          onChange={(ev) =>
            set({ ...e, state: ev.target.value as Entry["state"] })
          }
        >
          <option value="Logged">Record only</option>
          <option>Proposed</option>
          <option>Approved</option>
        </select>
      </label>
      {timed.includes(e.kind) && duration(e) > 0 && (
        <p className="ev-wide" role="status">
          {hours(duration(e))} of {e.kind.toLowerCase()} time.{" "}
          {e.kind === "Travel"
            ? "Record fares separately from labour."
            : rate === 0
              ? "No suggested rate. Use Record only until a fee is agreed."
              : "Applying a rate creates a proposal for review."}
        </p>
      )}
      {stale && (
        <p className="ev-wide" role="alert">
          The time or activity changed. Reapply the rate or correct the amount
          before saving.
        </p>
      )}
      {rate > 0 && (
        <button
          type="button"
          onClick={(ev) => {
            const input = ev.currentTarget.form!.elements.namedItem(
              "amount",
            ) as HTMLInputElement;
            input.value = (rate / 100).toFixed(2);
            mark(rate);
            set({ ...e, state: "Proposed" });
          }}
        >
          Apply {moneyAED(rate)} ·{" "}
          {e.kind === "On site"
            ? "first hour in full, then per minute"
            : "prorated by minute"}
        </button>
      )}
      <label className="ev-wide">
        <input name="visible" type="checkbox" defaultChecked={e.visible} />{" "}
        Include in client preview and invoice
      </label>
      <button disabled={stale} className="ev-primary">
        Save entry
      </button>
      <button type="button" onClick={cancel}>
        Cancel
      </button>
    </form>
  );
}
export default function EventAccounts() {
  const [accounts, list] = useState<Account[]>([]),
    [page, setPage] = useState(1);
  const [record, set] = useState<RecordView>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [tab, show] = useState("History"),
    [editing, edit] = useState<Entry>(),
    [newClient, create] = useState(false),
    [invoice, pick] = useState(-1);
  const [prior, preview] = useState<Report>();
  const [uploadDate, date] = useState(todayDubai());
  useEffect(() => {
    let current = true;
    post<{ accounts: Account[] }>({ action: "list", version: page })
      .then((r) => {
        if (current) list(r.accounts);
      })
      .catch((e) => {
        if (current) fail(e.message);
      });
    return () => {
      current = false;
    };
  }, [page]);
  async function run(job: () => Promise<void>) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      await job();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Unable to save changes.");
    } finally {
      wait(false);
    }
  }
  const ledger = record?.ledger;
  const base = { id: record?.id, version: record?.version };
  async function update(action: string, extra: object = {}) {
    const r = await post<RecordView>({ ...base, action, ...extra });
    preview(undefined);
    set(r);
    edit(undefined);
    create(false);
    pick(-1);
    const { client, project } = r.ledger.profile;
    list((old) => [
      { id: r.id, name: client + " · " + project },
      ...old.filter((a) => a.id !== r.id),
    ]);
    if (["create", "open", "save"].includes(action)) show(r.managed&&action==="open"?"Project":"History");
  }
  function save(data: Ledger) {
    const issue = issues(data.rows);
    if (issue) {
      fail(issue);
      return;
    }
    void run(() => update(newClient ? "create" : "save", { data }));
  }
  async function upload(file: File) {
    if (!record || !file.size || file.size > 50 * 1024 * 1024)
      throw Error("Choose a file up to 50 MB.");
    const { key, token } = await post<{ key: string; token: string }>({
      ...base,
      action: "upload",
    });
    const result = await supabase.storage
      .from("event-records-private")
      .uploadToSignedUrl(record.id + "/files/" + key, token, file, {
        upsert: false,
      });
    if (result.error)
      throw Error(
        "Upload failed. Choose a PDF, image, MP4 or spreadsheet under 50 MB.",
      );
    await update("attach", { key, name: file.name, date: uploadDate });
  }
  function download(key: string) {
    void run(async () =>
      location.assign(
        (await post<{ url: string }>({ ...base, action: "download", key })).url,
      ),
    );
  }
  return (
    <div className="ev" lang="en" dir="ltr">
      <fieldset disabled={busy}>
        <div className="ev-top">
          <h2>Event accounts</h2>
          <button
            onClick={() => {
              create(true);
              set(undefined);
              edit(undefined);
              fail("");
            }}
          >
            + New account
          </button>
        </div>
        <div className="ev-controls">
          {page > 1 && (
            <button onClick={() => setPage(page - 1)}>Previous</button>
          )}
          <select
            aria-label="Choose account"
            value={record?.id || ""}
            onChange={(e) => {
              if (e.target.value)
                void run(() => update("open", { id: e.target.value }));
            }}
          >
            <option value="">Choose a project</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {accounts.length >= 10 && (
            <button onClick={() => setPage(page + 1)}>Next</button>
          )}
          {record && (
            <button onClick={() => run(() => update("open"))}>
              Reload · v{record.version}
            </button>
          )}
        </div>
        {busy && <p role="status">Working…</p>}
        {error && <p role="alert">{error}</p>}
        {!newClient && !record && (
          <div className="ev-help">
            <h3>Choose a project to get started</h3>
            <p>
              <b>History</b> tracks call-outs, hours, parts sourcing and
              payments. Set agreed rates in <b>Account</b>.
            </p>
            <p>
              <b>Invoices</b> shows a printable draft. <b>Client preview</b>{" "}
              lets you check exactly which entries and files you’re about to
              share.
            </p>
            {accounts.map((a) => (
              <button
                key={a.id}
                onClick={() => void run(() => update("open", { id: a.id }))}
              >
                {a.name} →
              </button>
            ))}
          </div>
        )}
        {newClient && (
          <ProfileForm
            p={empty}
            save={(profile) => save({ profile, rows: [], files: [] })}
          />
        )}
        {record && ledger && (
          <div key={tab==="Project"?record.id:record.id + record.version}>
            <nav className="ev-controls">
              {[
                ...(record.managed?["Project"]:[]),
                "History",
                "Account",
                "Files",
                ...(record.projectBilling ? [] : ["Invoices"]),
                ...(record.managed?[]:["Client preview"]),
                "Revisions",
              ].map((t) => (
                <button
                  aria-pressed={tab === t}
                  key={t}
                  onClick={() => {
                    show(t);
                    preview(undefined);
                    edit(undefined);
                    fail("");
                  }}
                >
                  {t}
                </button>
              ))}
            </nav>
            {tab==="Project"&&record.managed&&<EventProject id={record.id} onRevision={()=>void run(()=>update("open"))}/>}
            {tab === "Account" && (
              <ProfileForm
                p={ledger.profile}
                save={(profile) => save({ ...ledger, profile })}
              />
            )}
            {tab === "History" &&
              (editing ? (
                <Editor
                  p={ledger.profile}
                  row={editing}
                  cancel={() => edit(undefined)}
                  save={(e) =>
                    save({
                      ...ledger,
                      rows: [...ledger.rows.filter((x) => x.id !== e.id), e],
                    })
                  }
                />
              ) : (
                <>
                  <button
                    className="ev-primary"
                    onClick={() =>
                      edit({
                        id: crypto.randomUUID(),
                        date: todayDubai(),
                        kind: "Request",
                        text: "",
                        start: "",
                        end: "",
                        state: "Logged",
                        cost: 0,
                        amount: 0,
                        visible: false,
                      })
                    }
                  >
                    {record.projectBilling ? "+ Log activity" : "+ Log activity or transaction"}
                  </button>
                  <p>
                    {record.projectBilling && "For payments and approved charges, use Project → Billing & payments. "}Record each call-out once. Split site work, travel, sourcing
                    and standby into separate intervals. Record-only entries add
                    time without adding a fee.
                  </p>
                  <Timeline
                    data={{
                      ...ledger.profile,
                      updated: "",
                      rows: ledger.rows,
                      files: ledger.files,
                    }}
                    download={download}
                    edit={(e) => {
                      edit(e);
                      document.querySelector(".ev")?.scrollIntoView();
                    }}
                  />
                </>
              ))}
            {tab === "Files" && (
              <>
                <p>
                  New uploads are private. Tick the files for the next client
                  snapshot. Previously shared copies stay available until you
                  update or revoke the link.
                </p>
                <div className="ev-controls">
                  <input
                    aria-label="File date"
                    type="date"
                    value={uploadDate}
                    onChange={(ev) => date(ev.target.value)}
                  />
                  <input
                    aria-label="Upload private file"
                    type="file"
                    accept=".pdf,.mp4,.jpg,.jpeg,.png,.webp,.xlsx,.csv"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void run(() => upload(f));
                    }}
                  />
                </div>
                {ledger.files.map((f) => (
                  <div className="ev-top" key={f.key}>
                    <button onClick={() => download(f.key)}>
                      {f.date} · {f.name} ↓
                    </button>
                    <label>
                      <input
                        type="checkbox"
                        checked={f.visible}
                        onChange={() =>
                          void run(() =>
                            update("save", {
                              data: {
                                ...ledger,
                                files: ledger.files.map((x) =>
                                  x === f ? { ...x, visible: !x.visible } : x,
                                ),
                              },
                            }).then(() => show("Files")),
                          )
                        }
                      />{" "}
                      Include
                    </label>
                  </div>
                ))}
              </>
            )}
            {tab === "Invoices" && (
              <>
                <p>
                  One cumulative invoice per account. Save a new revision to
                  replace an earlier total. Confirm the tax treatment, bank
                  details and approvals first. No email or payment is triggered.
                </p>
                <div className="ev-controls">
                  <select
                    aria-label="Invoice version"
                    value={invoice}
                    onChange={(e) => pick(Number(e.target.value))}
                  >
                    <option value={-1}>Working draft</option>
                    {record.statements.map((s, i) => (
                      <option key={i} value={i}>
                        {s.number} · {s.date}
                      </option>
                    ))}
                  </select>
                  <button onClick={() => window.print()}>
                    Print / Save PDF
                  </button>
                  <button
                    disabled={invoice >= 0}
                    onClick={() => {
                      if (
                        confirm(
                          "Freeze a new invoice revision using only approved charges? Proposals will be excluded.",
                        )
                      )
                        void run(() =>
                          update("freeze").then(() =>
                            pick(record.statements.length),
                          ),
                        );
                    }}
                  >
                    Freeze approved invoice
                  </button>
                </div>
                <EventInvoice
                  doc={
                    record.statements[invoice] ??
                    statement(
                      ledger,
                      "CT-" +
                        record.id.slice(0, 12).toUpperCase() +
                        "-D" +
                        record.version,
                      true,
                    )
                  }
                />
              </>
            )}
            {tab === "Revisions" && (
              <>
                <label>
                  Saved version · read only
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const version = Number(e.target.value);
                      preview(undefined);
                      if (version)
                        void run(async () =>
                          preview(
                            await post<Report>({
                              action: "history",
                              id: record.id,
                              version,
                            }),
                          ),
                        );
                    }}
                  >
                    <option value="">Select a revision</option>
                    {Array.from({ length: record.version }, (_, i) => (
                      <option key={i} value={record.version - i}>
                        v{record.version - i}
                        {record.shared === record.version - i
                          ? " · Shared"
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>
                {prior && (
                  <>
                    <p>
                      {prior.project} ·{" "}
                      {new Date(prior.updated).toLocaleString("en-GB", {
                        timeZone: "Asia/Dubai",
                      })}{" "}
                      GST · Internal record including private entries
                    </p>
                    <Timeline data={prior} download={download} />
                  </>
                )}
              </>
            )}
            {tab === "Client preview" && (
              <>
                <p>
                  Preview of your next read-only snapshot. It excludes private
                  entries, contact details, internal costs, bank details and
                  generated invoices. Anyone with the link can download included
                  files. Check their contents first.
                </p>
                <div className="ev-controls">
                  <button
                    className="ev-primary"
                    onClick={() => {
                      if (
                        confirm(
                          "Create a 30-day link for this preview and invalidate any old link? Save the new link now.",
                        )
                      )
                        void run(() => update("share"));
                    }}
                  >
                    {record.shared ? "Replace link" : "Create link"}
                  </button>
                  {!!record.shared && (
                    <>
                      <button
                        onClick={() => {
                          if (
                            confirm(
                              "Replace the snapshot on the existing link?",
                            )
                          )
                            void run(() => update("refresh"));
                        }}
                      >
                        Update shared snapshot
                      </button>
                      <button onClick={() => run(() => update("revoke"))}>
                        Revoke
                      </button>
                      <span>
                        Shared v{record.shared} · expires{" "}
                        {record.expires.slice(0, 10)}
                      </span>
                    </>
                  )}
                </div>
                {record.link && (
                  <label>
                    Save this link before leaving
                    <input
                      readOnly
                      onFocus={(e) => e.target.select()}
                      value={location.origin + record.link}
                    />
                  </label>
                )}
                <Timeline data={clientReport(ledger, "")} download={download} />
              </>
            )}
          </div>
        )}
      </fieldset>
    </div>
  );
}
