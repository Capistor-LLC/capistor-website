import { useCopy, displayLocale, useLocale } from "../i18n/locale";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { Notice } from "./Shell";
import type { Order, Appointment } from "./types";

type Call = Appointment & { client_orders?: { reference: string } };
type Queue = {
  items: { channel: string; status: string; order_id?: string }[];
};
export function Today({
  orders,
  user,
  mail,
  show,
  reload,
}: {
  orders: Order[];
  user?: string;
  mail: boolean;
  show: (tab: string) => void;
  reload: () => Promise<void>;
}) {
  const tr = useCopy();
  const ar = useLocale().lang === "ar";
  const [calls, setCalls] = useState<Call[]>([]);
  const [alerts, setAlerts] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const timer = setInterval(() => setNow(Date.now()), 60000);
    setLoading(true);
    setError("");
    Promise.all([
      api<{ appointments: Call[]; meetings: Call[]; upcoming?: Call[] }>(
        "calendar",
      ).then((c) => {
        if (active)
          setCalls(
            (c.upcoming ?? [...c.meetings, ...c.appointments])
              .filter((a) => a.status === "scheduled")
              .sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
          );
      }),
      mail &&
        api<Queue>("notifications").then((q) => {
          if (active)
            setAlerts(
              q.items.filter(
                (n) =>
                  n.channel === "email" &&
                  ["queued", "failed"].includes(n.status),
              ).length,
            );
        }),
    ])
      .catch(() => {
        if (active)
          setError(
            "Calendar or email data could not be refreshed. Open its tab to check.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [orders, mail]);
  const day = (n: number) => new Date(n + 14400000).toISOString().slice(0, 10);
  const today = day(now);
  const rows = orders
    .flatMap((o) => {
      const reasons: string[] = [];
      let rank = 10;
      function add(n: number, text: string) {
        rank = Math.min(rank, n);
        reasons.push(tr(text));
      }
      if (o.payment_status === "disputed") add(0, "Disputed payment");
      if (o.lastIncoming && user) {
        try {
          if (
            localStorage.getItem("project-read/" + user + "/" + o.id) !==
            o.lastIncoming
          )
            add(1, "Client replied");
        } catch {
          add(1, "Check replies");
        }
      }
      if (!["completed", "cancelled"].includes(o.status)) {
        const due =
          o.nextStep?.due || (o.due_at ? day(Date.parse(o.due_at)) : null);
        if (due)
          add(
            due < today ? 0 : due === today ? 2 : 7,
            (due < today
              ? tr("Overdue")
              : due === today
                ? tr("Due today")
                : due) +
              " · " +
              (o.nextStep?.title || tr("Project delivery")),
          );
        if (o.needsPlan) add(3, "Plan checkpoints");
        if (o.status === "scoping" || o.status === "received")
          add(4, "Prepare proposal");
        if (o.payment_status === "pending") add(3, "Check payment");
        if (
          !reasons.length &&
          o.payment_status === "paid" &&
          !o.item_snapshot.booking_required
        )
          add(6, "Review next action");
      }
      if (o.drafts)
        add(
          3,
          o.drafts +
            " " +
            tr(
              o.drafts === 1
                ? "checkpoint email to review"
                : "checkpoint emails to review",
            ),
        );
      return reasons.length ? [{ o, rank, reasons }] : [];
    })
    .sort((a, b) => a.rank - b.rank);
  const upcoming = calls.filter((c) => Date.parse(c.ends_at) > now).slice(0, 5);
  return (
    <section className="panel desk-today">
      <div className="today-title">
        <h2>
          {new Date(now).toLocaleDateString(displayLocale() ?? "en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            timeZone: "Asia/Dubai",
          })}
        </h2>
        <button
          className="small-button"
          disabled={loading}
          onClick={() =>
            reload().catch(() => setError("Could not refresh orders."))
          }
        >
          {tr("Refresh")}
        </button>
      </div>
      <div className="desk-figures">
        <button onClick={() => show("orders")}>
          <b>
            {
              orders.filter(
                (o) =>
                  o.payment_status === "paid" &&
                  !["completed", "cancelled"].includes(o.status),
              ).length
            }
          </b>
          {tr("active paid orders")}
        </button>
        <button onClick={() => show("calendar")}>
          <b>
            {loading || error
              ? "—"
              : calls.filter(
                  (c) =>
                    Date.parse(c.ends_at) > now &&
                    day(Date.parse(c.starts_at)) === today,
                ).length}
          </b>
          {ar ? "مكالمات اليوم" : "Calls today"}
        </button>
        <a href="#desk-priority">
          <b>{rows.filter((r) => r.rank <= 2).length}</b>
          {ar ? "عاجل أو مستحق اليوم" : "Urgent or due today"}
        </a>
      </div>
      <p className="micro">
        {tr("Dubai time · Latest")} {orders.length} {ar ? "طلب" : "orders"}
      </p>
      {error && <Notice error>{tr(error)}</Notice>}
      {!!alerts && (
        <button className="text-link" onClick={() => show("notifications")}>
          {tr("Review")} {alerts} {tr("pending or failed emails →")}
        </button>
      )}
      <h3 id="desk-priority">{tr("Needs attention")}</h3>
      {rows.map(({ o, rank, reasons }) => (
        <Link
          className={"today-line" + (rank === 0 ? " urgent" : "")}
          key={o.id}
          to={"/portal/orders/" + o.id}
        >
          <strong>{o.reference}</strong>
          <span>
            {o.client_name} · {tr(o.item_snapshot.title)}
          </span>
          <span>{reasons.join(" / ")} →</span>
        </Link>
      ))}
      {!rows.length && <p>{tr("No outstanding actions in this list.")}</p>}
      <h3>{tr("Upcoming calls")}</h3>
      {upcoming.map((a) => (
        <Link
          className="today-line"
          to={"/portal/orders/" + a.order_id + "?tab=meetings"}
          key={a.id}
        >
          <strong>
            {new Date(a.starts_at).toLocaleString(displayLocale() ?? "en-GB", {
              timeZone: "Asia/Dubai",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </strong>
          <span>
            {a.client_orders?.reference} ·{" "}
            {Math.round(
              (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000,
            )}{" "}
            {tr("minutes")}
          </span>
          <span>{tr("Open order →")}</span>
        </Link>
      ))}
      {loading ? (
        <p>{tr("Checking the calendar…")}</p>
      ) : (
        !upcoming.length && !error && <p>{tr("No upcoming calls.")}</p>
      )}
    </section>
  );
}
