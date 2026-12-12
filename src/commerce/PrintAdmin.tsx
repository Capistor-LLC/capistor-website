import { useState, useEffect } from "react";
import { api } from "./api";
import {
  palette,
  labels,
  durationText,
  dubaiTime,
  type PrintDesk,
} from "./printModel";
import { money } from "./types";
import { Link } from "react-router-dom";
import "./printing.css";
export default function PrintAdmin() {
  const [desk, show] = useState<PrintDesk>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function refresh() {
    show(await api<PrintDesk>("print-admin", { action: "view" }));
  }
  useEffect(() => {
    void refresh().catch((e) => fail(e.message));
  }, []);
  async function run(action: string, data: Record<string, unknown> = {}) {
    wait(true);
    fail("");
    try {
      if (action !== "view") {
        const r = await api<{ url?: string }>("print-admin", {
          action,
          version: desk?.version,
          ...data,
        });
        if (action === "download" && r.url) {
          const a = document.createElement("a");
          a.href = r.url;
          a.referrerPolicy = "no-referrer";
          a.click();
          return;
        }
      }
      await refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const orders =
    desk?.orders
      .filter((o) => o.payment_status === "paid" && o.status !== "cancelled")
      .sort((a, b) => a.job.quote.start - b.job.quote.start) || [];
  const upcoming = orders.filter((o) => o.status !== "completed");
  const buy: Record<string, number> = {};
  for (const o of upcoming)
    for (const s of o.job.quote.supplies)
      if (s.packs) buy[s.key] = (buy[s.key] || 0) + s.packs;
  return (
    <div className="fab fab-admin">
      <div className="fab-row">
        <Link className="text-link" to="/services/3d-printing">
          Open customer calculator ↗
        </Link>
        <button
          className="small-button"
          disabled={busy}
          onClick={() => run("view")}
        >
          Refresh
        </button>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {desk && (
        <fieldset key={desk.version} disabled={busy}>
          <div className="fab-date">
            <strong>
              {upcoming.length} active paid jobs ·{" "}
              {desk.enabled ? "Accepting orders" : "New orders paused"}
            </strong>
            {Object.entries(buy).map(([key, n]) => (
              <div key={key}>
                {key} · {n} × 1 kg
              </div>
            ))}
            {upcoming.length
              ? "Full rolls budgeted across open jobs. Check purchases before reordering."
              : "Paid orders will appear here with the exact model, colours and scheduled pickup."}
          </div>
          {upcoming.map((o) => (
            <section key={o.id} className="panel">
              <div className="fab-row">
                <strong>
                  {o.reference} · {money(o.job.quote.total, "AED")}
                </strong>
                <Link className="text-link" to={"/portal/orders/" + o.id}>
                  Open order
                </Link>
              </div>
              <p>
                Print from {dubaiTime(o.job.quote.start)} · Pickup estimate{" "}
                {dubaiTime(o.job.quote.ready)}
              </p>
              {o.job.quote.lines.map((l, i) => (
                <div className="fab-row" key={i}>
                  <span>
                    <b>
                      Part {i + 1} × {l.qty} · {labels(l)}
                    </b>
                    <br />
                    {l.shape.mm.map((v) => v.toFixed(1)).join(" × ")} mm ·{" "}
                    {l.layer} mm layers · {l.infill}% infill ·{" "}
                    {durationText(l.minutes * l.qty)} · ~{l.grams * l.qty} g
                    {l.colours.length > 1 && " · Equal bands from base to top"}
                  </span>
                  <button
                    className="small-button"
                    onClick={() => run("download", { id: o.id, index: i })}
                  >
                    STL ↓
                  </button>
                </div>
              ))}
              {o.job.quote.supplies.map((r) => (
                <p key={r.key}>
                  {r.key} · ~{r.grams} g estimated · {r.stock} g allocated from
                  stock · {r.packs} new rolls
                </p>
              ))}
            </section>
          ))}
          <section className="panel">
            <h3>Available filament</h3>
            <p>
              Weigh and enter the total free grams for a colour, excluding the
              spool, reserved material and client-owned leftovers. Stock is only
              reused when logged.
            </p>
            {Object.entries(desk.stock).map(([k, g]) => (
              <div className="fab-row" key={k}>
                <b>{k}</b>
                {g} g
              </div>
            ))}
            <form
              className="fab-fields"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run("stock", {
                  ...Object.fromEntries(f),
                  grams: Number(f.get("grams")),
                  used: Number(f.get("used")),
                });
              }}
            >
              <label>
                Material
                <select name="material">
                  <option>PLA</option>
                  <option>PETG</option>
                </select>
              </label>
              <label>
                Colour
                <select name="colour">
                  {Object.keys(palette).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Order
                <select name="order">
                  <option value="">Stock check</option>
                  {orders.map((o) => (
                    <option key={o.id}>{o.reference}</option>
                  ))}
                </select>
              </label>
              <label>
                Actual used (g)
                <input
                  type="number"
                  min={0}
                  name="used"
                  defaultValue="0"
                  required
                />
              </label>
              <label>
                Free now (g)
                <input
                  type="number"
                  name="grams"
                  min={0}
                  max={100000}
                  required
                />
              </label>
              <button className="button">Save stock count</button>
            </form>
            <details>
              <summary>Stock history</summary>
              {desk.log.map((r) => (
                <p key={r.at}>
                  {dubaiTime(r.at)} · {r.order || "Count"} · {r.key} · {r.used}{" "}
                  g used · {r.grams} g free
                </p>
              ))}
            </details>
          </section>
          <section className="panel">
            <h3>Printer calendar</h3>
            <p>
              Monday–Saturday, 09:00–18:00 Dubai. Block additional dates for
              maintenance or other projects. Existing orders keep their original
              slots.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run("settings", {
                  blocked: String(f.get("blocked"))
                    .trim()
                    .split(/[\s,]+/)
                    .filter(Boolean),
                  enabled: f.has("enabled"),
                });
              }}
            >
              <label>
                Unavailable days (YYYY-MM-DD)
                <textarea
                  name="blocked"
                  defaultValue={desk.blocked.join("\n")}
                  placeholder="2027-01-01"
                />
              </label>
              <label className="fab-check">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={desk.enabled}
                />{" "}
                Accept new orders
              </label>
              <button className="button">Save availability</button>
            </form>
          </section>
          <details>
            <summary>Reservations and past prints</summary>
            {desk.orders.map((o) => (
              <p key={o.id}>
                {o.reference} · {o.payment_status} ·{" "}
                {o.status === "awaiting_payment" && o.job.until < Date.now()
                  ? "checkout time elapsed"
                  : o.status}{" "}
                ·{" "}
                {o.job.quote.lines
                  .map((l) => labels(l) + " × " + l.qty)
                  .join(", ")}
              </p>
            ))}
          </details>
        </fieldset>
      )}
    </div>
  );
}
