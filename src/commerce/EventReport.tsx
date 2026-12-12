import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { api } from "./api";
import {
  type Report,
  type Entry,
  moneyAED,
  hours,
  totals,
  duration,
  sortRows,
} from "./eventLedger";
import "./events.css";

export function Timeline({
  data,
  download,
  edit,
}: {
  data: Report;
  download: (key: string) => void;
  edit?: (e: Entry) => void;
}) {
  const [date, setDate] = useState("");
  const all = sortRows(data.rows);
  const days = [...new Set(all.map((r) => r.date))].reverse();
  const rows = all.filter((r) => !date || date === r.date);
  const t = totals(rows);
  return (
    <>
      <div className="ev-top">
        <h3>{edit ? "Account history" : "Service history"}</h3>
        <select
          aria-label="Service date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        >
          <option value="">All dates · Dubai time</option>
          {days.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </div>
      <div className="ev-stats">
        {Object.entries({
          Engaged: hours(t.time),
          "On site": hours(t.site),
          "Calls / call-outs": t.calls + " / " + t.visits,
          Approved: moneyAED(t.approved),
          "Net paid": moneyAED(t.received),
          [date
            ? "Day movement"
            : t.balance < 0
              ? "Client credit"
              : "Balance due"]: moneyAED(
            date ? t.balance : Math.abs(t.balance),
          ),
          "For approval": moneyAED(t.proposed),
          ...(edit
            ? {
                "Parts sourcing": hours(t.sourcing),
                Travel: hours(t.travel),
                "Time proposed": hours(t.proposedMinutes),
                "Time approved": hours(t.approvedMinutes),
                Expenses: moneyAED(t.cost),
                "Net after costs": moneyAED(t.received - t.cost),
              }
            : {}),
        }).map(([k, v]) => (
          <div key={k}>
            {k}
            <b>{v}</b>
          </div>
        ))}
      </div>
      <p>
        Proposals are excluded from the balance. Times include travel and
        standby where logged.
      </p>
      {days
        .filter((d) => !date || date === d)
        .map((d) => {
          const current = rows.filter((e) => e.date === d);
          const balance = totals(all.filter((e) => e.date <= d)).balance;
          return (
            <section key={d} className="ev-day">
              <div className="ev-top">
                <strong>
                  {d} · {hours(totals(current).time)}
                </strong>
                <span>
                  Closing {balance < 0 ? "credit" : "balance"}{" "}
                  {moneyAED(Math.abs(balance))}
                </span>
              </div>
              {current.map((e) => (
                <div className="ev-row" key={e.id}>
                  <div>
                    {e.start || "—"}
                    {e.end ? " – " + e.end : ""}
                    <small>{duration(e) > 0 && hours(duration(e))}</small>
                  </div>
                  <div>
                    <strong>
                      {e.kind}
                      {edit && !e.visible ? " · Private" : ""}
                    </strong>
                    <div dir="auto">{e.text}</div>
                  </div>
                  <div>
                    {e.state !== "Logged" && (
                      <>
                        <b>{moneyAED(e.amount)}</b>
                        <small>
                          {e.state === "Proposed"
                            ? "For approval"
                            : e.kind === "Payment"
                              ? "Received"
                              : e.state}
                        </small>
                      </>
                    )}
                    {edit && e.cost > 0 && (
                      <small>Cost {moneyAED(e.cost)}</small>
                    )}
                  </div>
                  {edit && <button onClick={() => edit(e)}>Edit</button>}
                </div>
              ))}
            </section>
          );
        })}
      {!rows.length && <p>No activity recorded for this period.</p>}
      {data.files.length > 0 && (
        <>
          <h3>Original files</h3>
          {data.files.map((f) => (
            <button
              className="ev-file"
              key={f.key}
              onClick={() => download(f.key)}
            >
              {f.date} · {f.name} ↓ {edit && !f.visible ? " · Private" : ""}
            </button>
          ))}
        </>
      )}
    </>
  );
}
function access() {
  const [id, token] = location.hash.slice(1).split(".");
  return { id, token };
}
export default function EventReport() {
  const [report, set] = useState<Report>();
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    function load() {
      set(undefined);
      fail("");
      const link = access();
      api<Report>("event-report", link)
        .then((v) => {
          if (active && access().token === link.token) set(v);
        })
        .catch(() => {
          if (active)
            fail(
              "Unable to open this link. Check the full address and its expiry.",
            );
        });
    }
    load();
    window.addEventListener("hashchange", load);
    return () => {
      active = false;
      window.removeEventListener("hashchange", load);
    };
  }, []);
  return (
    <main dir="ltr" lang="en" className="ev ev-report">
      <Helmet>
        <title>Private service record | Capistor</title>
        <meta name="robots" content="noindex,nofollow,noarchive" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      <header>
        <strong>capistor</strong>
        <span>Private · Read only</span>
      </header>
      {error && <p role="alert">{error}</p>}
      {report ? (
        <>
          <h1>{report.client}</h1>
          <h2>{report.project}</h2>
          <p>
            {report.ref} · Updated{" "}
            {new Date(report.updated).toLocaleString("en-GB", {
              timeZone: "Asia/Dubai",
            })}{" "}
            GST
          </p>
          <Timeline
            data={report}
            download={async (key) => {
              try {
                location.assign(
                  (
                    await api<{ url: string }>("event-report", {
                      ...access(),
                      key,
                    })
                  ).url,
                );
              } catch {
                fail("File unavailable. Reload to check this link.");
              }
            }}
          />
          <p>
            Anyone with this link can read these records. Share only with
            authorised colleagues.
          </p>
        </>
      ) : (
        !error && <p>Opening service record…</p>
      )}
    </main>
  );
}
