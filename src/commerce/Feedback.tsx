import { useEffect, useState, type FormEvent } from "react";
import { useCopy } from "../i18n/locale";
import { api } from "./api";

type SavedFeedback = { stars: number; created_at: string };
type StaffFeedback = SavedFeedback & {
  order_id: string;
  clarity: number | null;
  communication: number | null;
  delivery: number | null;
  comment: string;
  allow_testimonial: boolean;
  client_orders: { reference: string; client_name: string };
};
const detailScores = [
  { field: "clarity", label: "Clarity of the advice or deliverable" },
  { field: "communication", label: "Communication" },
  { field: "delivery", label: "Delivery experience" },
] as const;

export function OrderFeedback({ orderId }: { orderId: string }) {
  const tr = useCopy();
  const [saved, setSaved] = useState<SavedFeedback | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const result = await api<SavedFeedback | null>("order-feedback", undefined, { id: orderId });
        if (live) setSaved(result);
      } catch {
        if (live) setSaved(null);
      }
    }
    void load();
    return () => { live = false; };
  }, [orderId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const rating = (field: string) => Number(form.get(field)) || null;
    setBusy(true);
    setError("");
    try {
      setSaved(await api<SavedFeedback>("submit-order-feedback", {
        order_id: orderId,
        stars: rating("stars"),
        clarity: rating("clarity"),
        communication: rating("communication"),
        delivery: rating("delivery"),
        comment: String(form.get("comment") ?? ""),
        allow_testimonial: form.get("allow_testimonial") === "on",
      }));
    } catch (err) {
      setError(tr((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel" id="order-feedback" tabIndex={-1}>
    <h2>{tr("How was your order?")}</h2>
    {saved === undefined ? <p role="status">{tr("Loading feedback…")}</p> : saved
      ? <p role="status">{tr("Thank you for sharing your feedback.")} {saved.stars}/5 ★</p>
      : <form className="stack-form" onSubmit={submit}>
          <fieldset className="feedback-stars">
            <legend>{tr("Overall rating")}</legend>
            <div className="actions">
              {[1, 2, 3, 4, 5].map(stars => <label key={stars}>
                <input type="radio" name="stars" value={stars} required />
                <span>{stars} <span aria-hidden="true">★</span><span className="sr-only"> / 5</span></span>
              </label>)}
            </div>
          </fieldset>
          <div className="feedback-detail-grid">
            {detailScores.map(({ field, label }) => <label key={field}>{tr(label)}
              <select name={field} defaultValue="">
                <option value="">{tr("Optional")}</option>
                {[1, 2, 3, 4, 5].map(score => <option key={score} value={score}>{score}/5</option>)}
              </select>
            </label>)}
          </div>
          <label>{tr("What worked well or could be better?")}
            <textarea name="comment" rows={3} maxLength={4000} />
          </label>
          <p className="micro">{tr("Feedback is optional and private. For a reply, use the order conversation.")}</p>
          <label className="checkbox-line">
            <input name="allow_testimonial" type="checkbox" />
            {tr("Capistor may quote this feedback without naming me or my project.")}
          </label>
          <button type="submit" className="button" disabled={busy}>{tr("Send feedback")}</button>
          {error && <p role="alert">{error}</p>}
        </form>}
  </section>;
}

export function StaffFeedbackPanel() {
  const tr = useCopy();
  const [rows, setRows] = useState<StaffFeedback[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api<StaffFeedback[]>("staff-feedback").then(setRows).catch(e => setError(e.message));
  }, []);
  return <section className="panel">
    <h2>{tr("Customer feedback")}</h2>
    {error && <p role="alert">{tr(error)}</p>}
    {rows?.length === 0 && <p>{tr("No feedback has been submitted yet.")}</p>}
    {rows?.map(row => <article className="feedback-entry" key={row.order_id}>
      <h3>{row.client_orders.reference} · {row.client_orders.client_name} · {row.stars}/5 ★</h3>
      <p className="micro"><time dateTime={row.created_at}>{new Date(row.created_at).toLocaleDateString()}</time> · {
        tr(row.allow_testimonial ? "Permission to quote anonymously" : "Private feedback")
      }</p>
      {detailScores.filter(({field}) => row[field]).map(({ field, label }) =>
        <p key={field}>{tr(label)} · {row[field]}/5</p>)}
      {row.comment && <p className="prose-text">{row.comment}</p>}
    </article>)}
  </section>;
}
