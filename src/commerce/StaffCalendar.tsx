import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useCopy } from "../i18n/locale";
import { CalendarMonth } from "./CallCalendar";
import { useCalendarLanguage } from "./calendarLanguage";
import { dubaiDay, dubaiTime, dubaiTimezone, isCalendarDay, monthBounds } from "./consultation";
import type { Appointment, StaffMember } from "./types";
import { humanStatus } from "./types";
import { api } from "./api";
import { Notice } from "./Shell";

type StaffSlot = { id:string; starts_at:string; ends_at:string; status:string };
type Event = Appointment & { client_orders?: { reference:string } };
type Upcoming = Event & { kind:"consultation"|"project" };
type Hold = Omit<StaffSlot,"status"> & { order_id:string; state:"selected"|"checkout"; expires_at:string; client_orders?:{reference:string} };
type CalendarData = {
  slots:StaffSlot[];
  rescheduleTimes:StaffSlot[];
  appointments:Event[];
  meetings:Event[];
  reservations:Hold[];
  upcoming:Upcoming[];
};
const activeStatus = ["scheduled","completed","cancelled","no_show"];

export default function StaffCalendar({ role }: { role:StaffMember["role"] }) {
  const tr = useCopy();
  const { locale,text } = useCalendarLanguage();
  const today = dubaiDay();
  const [month,setMonth] = useState(today.slice(0,7));
  const [day,setDay] = useState(today);
  const [data,setData] = useState<{ month:string; calendar:CalendarData }>();
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const [refresh,setRefresh] = useState(0);
  const canSchedule = ["owner","admin","sales"].includes(role);
  const canManageCalls = canSchedule || role==="support";
  const dateTime = new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short",timeZone:dubaiTimezone});
  const time = new Intl.DateTimeFormat(locale,{timeStyle:"short",timeZone:dubaiTimezone});
  const dayTitle = new Intl.DateTimeFormat(locale,{dateStyle:"full",timeZone:"UTC"});
  useEffect(()=>{
    let active = true;
    api<CalendarData>("calendar",undefined,{month}).then(calendar=>{if (active) setData({month,calendar});})
      .catch(reason=>{if (active) setError(reason.message);});
    return ()=>{active=false;};
  },[month,refresh]);
  function showDay(nextDay: string) {
    if (!isCalendarDay(nextDay)) return;
    setDay(nextDay);
    setMonth(nextDay.slice(0,7));
    setError("");
  }
  const mutate = useCallback(async (action: string, body: unknown, success: string, form?: HTMLFormElement)=>{
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(action, body);
      form?.reset();
      setNotice(success);
      setRefresh(n=>n+1);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  },[]);
  const calendar = data?.month===month ? data.calendar : undefined;
  const upcoming = data?.calendar.upcoming ?? [];
  const calls = (calendar?.appointments ?? []).filter(a=>dubaiDay(a.starts_at)===day);
  const meetings = (calendar?.meetings ?? []).filter(a=>dubaiDay(a.starts_at)===day);
  const holds = (calendar?.reservations ?? []).filter(r=>dubaiDay(r.starts_at)===day);
  const slots = (calendar?.slots ?? []).filter(s=>dubaiDay(s.starts_at)===day);
  const agenda = [...calls.map(event=>({event,kind:"consultation" as const})),...meetings.map(event=>({event,kind:"project" as const}))]
    .sort((a,b)=>Number(b.event.status==="scheduled")-Number(a.event.status==="scheduled") || Date.parse(a.event.starts_at)-Date.parse(b.event.starts_at));

  function rescheduleChoices(appointment: Event) {
    const duration = Date.parse(appointment.ends_at)-Date.parse(appointment.starts_at);
    return (calendar?.rescheduleTimes ?? []).filter(slot=>{
      if (Date.parse(slot.starts_at)<=Date.now()) return false;
      const slotDuration = Date.parse(slot.ends_at)-Date.parse(slot.starts_at);
      if (duration!==3600_000) return slotDuration===duration;
      const local = new Date(Date.parse(slot.starts_at)+4*3600_000);
      return slotDuration===45*60_000 && local.getUTCMinutes()===0 && local.getUTCSeconds()===0 && local.getUTCHours()>=10 && local.getUTCHours()<=20;
    });
  }
  return <div className="staff-calendar">
    <section className="panel">
      <h2>{text("Upcoming appointments","المواعيد القادمة")}</h2>
      <p className="micro">{text("Consultations and project meetings · UAE time (UTC+4)","الاستشارات واجتماعات المشاريع · توقيت الإمارات (UTC+4)")}</p>
      {upcoming.length ? <ol className="staff-calendar-upcoming">{upcoming.map(a=><li key={a.id}>
        <div><strong>{dateTime.format(new Date(a.starts_at))}</strong>
          <p className="micro">{a.client_orders?.reference} · {a.kind==="project" ? text("Project meeting","اجتماع المشروع") : text("Consultation","استشارة")}</p></div>
        <button className="small-button" type="button" onClick={()=>showDay(dubaiDay(a.starts_at))}>{text("Show day","عرض اليوم")}</button>
      </li>)}</ol> : <p>{data ? text("No upcoming appointments.","لا توجد مواعيد قادمة.") : text("Loading calendar…","جارٍ تحميل التقويم…")}</p>}
    </section>
    {error && <Notice error>{tr(error)} <button className="small-button" type="button" onClick={()=>{setError("");setRefresh(n=>n+1);}}>{tr("Retry")}</button></Notice>}
    {notice && <Notice>{tr(notice)}</Notice>}
    <div className="staff-calendar-layout">
      <section className="panel">
        <div className="actions">
          <h2>{text("Monthly calendar","التقويم الشهري")}</h2>
          <button className="small-button" type="button" onClick={()=>showDay(today)}>{text("Today","اليوم")}</button>
        </div>
        <CalendarMonth month={month} selectedDay={day} onMonth={next=>showDay(monthBounds(next).first)} onDay={showDay} yearControls
          dayInfo={value=>{
            const count=(calendar ? [...calendar.appointments,...calendar.meetings,...calendar.reservations] : [])
              .filter(a=>dubaiDay(a.starts_at)===value && (!("status" in a) || a.status!=="cancelled")).length;
            return count ? {count,available:true,detail:text(`${count} agenda entries`,`${count} مواعيد`)} : null;
          }}/>
        <p className="micro">{text("Numbers mark booked calls, project meetings and active reservations. Select a day for its agenda.","تشير الأرقام إلى المكالمات المحجوزة واجتماعات المشاريع والحجوزات النشطة. اختر يومًا لعرض جدول أعماله.")}</p>
      </section>
      <section className="panel">
        <h2>{dayTitle.format(new Date(day+"T00:00:00Z"))}</h2>
        {!calendar && !error && <p role="status">{text("Loading this month…","جارٍ تحميل هذا الشهر…")}</p>}
        {calendar && !agenda.length && !holds.length && <p>{text("No appointments or reservations for this day.","لا توجد مواعيد أو حجوزات لهذا اليوم.")}</p>}
        {agenda.map(({event:a,kind})=>(
          <article key={a.id+a.starts_at+a.status} className="appointment-row">
            <strong>{time.format(new Date(a.starts_at))} – {time.format(new Date(a.ends_at))}</strong>
            <p className="micro">{tr(humanStatus(a.status))} · {kind==="project" ? text("Project meeting","اجتماع المشروع") : text("Consultation","استشارة")}</p>
            <div className="actions">
              <Link className="text-link" to={`/portal/orders/${a.order_id}${kind==="project" ? "?tab=meetings" : ""}`}>
                {a.client_orders?.reference ?? text("Open order","فتح الطلب")}
              </Link>
              {a.status==="scheduled" && /^https:\/\//i.test(a.meeting_url) && <a className="small-button" href={a.meeting_url} target="_blank" rel="noreferrer">{tr("Open meeting")}</a>}
            </div>
            {kind==="consultation" && canManageCalls && <details>
              <summary>{text("Manage consultation","إدارة الاستشارة")}</summary>
              <form className="stack-form" onSubmit={e=>{
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const target = f.get("slot_id");
                const status = target ? "scheduled" : f.get("status");
                if (!target && status==="cancelled" && a.status!=="cancelled" &&
                    !window.confirm(tr("Cancel this consultation? You can choose a new slot for the same order later."))) return;
                void mutate("update-appointment",{ id:a.id,slot_id:target||null,status,meeting_url:f.get("meeting_url")||"",notes:f.get("notes")||""},
                  target ? "Consultation rescheduled. Client email queued." : "Appointment updated.");
              }}>
                <label>{tr("Meeting URL")}<input name="meeting_url" type="url" defaultValue={a.meeting_url} /></label>
                <label>{tr("Status")}<select name="status" defaultValue={a.status}>{activeStatus.map(status=>
                  <option key={status} value={status}>{tr(humanStatus(status))}</option>)}</select></label>
                {["scheduled","cancelled"].includes(a.status) && <label>{tr("Move to a new time (UAE)")}
                  <select name="slot_id" defaultValue="">
                    <option value="">{tr("Keep current time")}</option>
                    {rescheduleChoices(a).map(slot=><option key={slot.id} value={slot.id}>{dateTime.format(new Date(slot.starts_at))}</option>)}
                  </select>
                </label>}
                <label>{tr("Notes visible to the client")}<textarea name="notes" defaultValue={a.notes} /></label>
                <button type="submit" className="small-button" disabled={busy}>{tr("Update appointment")}</button>
              </form>
            </details>}
          </article>
        ))}
        {holds.map(hold=><article key={hold.id} className="appointment-row">
          <strong>{time.format(new Date(hold.starts_at))} – {time.format(new Date(hold.ends_at))}</strong>
          <p className="micro">{hold.state==="checkout" ? text("Checkout hold","حجز أثناء الدفع") : text("Time reserved","وقت محجوز")} · {text("Deadline","المهلة")} {dateTime.format(new Date(hold.expires_at))}</p>
          <Link className="text-link" to={`/portal/orders/${hold.order_id}?tab=payment`}>{hold.client_orders?.reference ?? text("Open order","فتح الطلب")}</Link>
        </article>)}
        {calendar && <details>
          <summary>{text("Availability on this day","الأوقات المتاحة في هذا اليوم")}</summary>
          <p className="micro">{text("Daily hours are 10 a.m.–9 p.m. UAE time. The schedule adds the next 30 days automatically.","ساعات العمل اليومية من ١٠ صباحًا إلى ٩ مساءً بتوقيت الإمارات. يُضاف جدول الثلاثين يومًا القادمة تلقائيًا.")}</p>
          {slots.map(slot=><div className="appointment-row" key={slot.id}>
            <p><span className="badge">{tr(humanStatus(slot.status))}</span> {time.format(new Date(slot.starts_at))} – {time.format(new Date(slot.ends_at))}</p>
            {canSchedule && ["open","blocked"].includes(slot.status) && Date.parse(slot.starts_at)>Date.now() && <button
              className="small-button" type="button" disabled={busy}
              onClick={()=>void mutate("set-availability",{id:slot.id,status:slot.status==="open" ? "blocked" : "open"},"Availability updated.")}>
              {slot.status==="open" ? tr("Block this time") : tr("Reopen this time")}
            </button>}
          </div>)}
          {canSchedule && day>=today && <form className="stack-form" key={day} onSubmit={e=>{
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void mutate("add-availability",{starts_at:dubaiTime(`${day}T${f.get("start")}`),ends_at:dubaiTime(`${day}T${f.get("end")}`)},
              "Availability published.",e.currentTarget);
          }}>
            <label>{text("Start (UAE)","البدء (الإمارات)")}<input name="start" type="time" required defaultValue="10:00" /></label>
            <label>{text("End (UAE)","النهاية (الإمارات)")}<input name="end" type="time" required defaultValue="10:45" /></label>
            <button className="small-button" type="submit" disabled={busy}>{tr("Add available time")}</button>
          </form>}
        </details>}
      </section>
    </div>
  </div>;
}
