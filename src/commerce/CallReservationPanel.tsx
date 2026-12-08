import { useCopy } from "../i18n/locale";
import { useState } from "react";
import CallCalendar from "./CallCalendar";
import { useCalendarLanguage } from "./calendarLanguage";
import { dubaiTimezone, type CalendarTime, type CallReservation } from "./consultation";
import { api } from "./api";

export default function CallReservationPanel({ orderId, hold, now, busy, refresh }: {
  orderId: string;
  hold: CallReservation | null | undefined;
  now: number;
  busy: boolean;
  refresh: () => Promise<unknown>;
}) {
  const { locale, text } = useCalendarLanguage();
  const tr = useCopy();
  const [choosing,setChoosing] = useState(false);
  const [time,setTime] = useState<CalendarTime|null>(null);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const format = new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short",timeZone:dubaiTimezone});
  const selected = hold?.state==="selected" && Date.parse(hold.expires_at)>now;
  const provider = hold?.state==="checkout";
  const overdue = provider && Date.parse(hold.expires_at)<=now;
  async function reserve() {
    if (!time) return;
    setSaving(true);
    setError("");
    try {
      await api("choose-call-slot",{order_id:orderId,slot_id:time.id});
      setChoosing(false);
      setTime(null);
      await refresh();
    } catch (reason) {
      setError((reason as Error).message);
      setTime(null);
    } finally { setSaving(false); }
  }
  return <div className="call-pay-reselect">
    <h3>{text("Your consultation time","موعد استشارتك")}</h3>
    {(selected||provider) && hold && <>
      <p><strong>{format.format(new Date(hold.starts_at))}</strong> · {text("60 minutes · UAE time","٦٠ دقيقة · توقيت الإمارات")}</p>
      <p className="micro">{overdue
        ? text("Stripe is checking the expired checkout. Refresh before choosing another time or paying again.","يتحقق Stripe من جلسة الدفع المنتهية. حدّث الحجز قبل اختيار موعد آخر أو الدفع مجددًا.")
        : text("Reserved until","محجوز حتى") + " " + format.format(new Date(hold.expires_at)) + " " + text("UAE time.","بتوقيت الإمارات.")}</p>
    </>}
    {selected && <button type="button" disabled={busy||saving} className="small-button" onClick={()=>setChoosing(!choosing)}>
      {choosing ? text("Keep current time","الإبقاء على الوقت الحالي") : text("Change time","تغيير الوقت")}
    </button>}
    {provider && <button type="button" className="small-button" disabled={busy||saving} onClick={()=>void refresh()}>
      {text("Check reservation","التحقق من الحجز")}
    </button>}
    {!selected && !provider && <p className="micro">{text("Choose an open time before starting payment.","اختر وقتًا متاحًا قبل بدء الدفع.")}</p>}
    {!provider && (choosing||!selected) && <>
      <CallCalendar value={time} onSelect={setTime} disabled={busy||saving} />
      {error && <p role="alert" className="notice">{tr(error)}</p>}
      <button type="button" className="small-button" disabled={!time||busy||saving} onClick={()=>void reserve()}>
        {saving ? text("Reserving…","جارٍ الحجز…") : text("Reserve this time","احجز هذا الوقت")}
      </button>
    </>}
  </div>;
}
