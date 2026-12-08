import { useEffect, useId, useState } from "react";
import { useCalendarLanguage } from "./calendarLanguage";
import { api } from "./api";
import { dubaiDay, dubaiTimezone, isCalendarDay, monthBounds, monthGrid, shiftDay,
  type CalendarTime } from "./consultation";
import { Notice } from "./Shell";
import "./call-calendar.css";

export function CalendarMonth({
  month, selectedDay, onMonth, onDay, dayInfo, minimum, maximum, yearControls = false,
}: {
  month: string;
  selectedDay: string | null;
  onMonth: (month: string) => void;
  onDay: (day: string) => void;
  dayInfo: (day: string) => { count: number; available?: boolean; detail: string } | null;
  minimum?: string;
  maximum?: string;
  yearControls?: boolean;
}) {
  const { locale, text, rtl } = useCalendarLanguage();
  const [year, monthNumber] = month.split("-").map(Number);
  const first = monthBounds(month).first;
  const current = dubaiDay();
  const minYear = Number((minimum ?? "2000-01").slice(0,4));
  const maxYear = Number((maximum ?? "2099-12").slice(0,4));
  const dates = new Intl.DateTimeFormat(locale,{dateStyle:"full",timeZone:"UTC"});
  const weekdays = new Intl.DateTimeFormat(locale,{weekday:"short",timeZone:"UTC"});
  const months = new Intl.DateTimeFormat(locale,{month:"long",timeZone:"UTC"});
  const numeral = new Intl.NumberFormat(locale,{useGrouping:false});
  const label = new Intl.DateTimeFormat(locale,{month:"long",year:"numeric",timeZone:"UTC"})
    .format(new Date(first+"T00:00:00Z"));
  const asMonth = (y: number, m: number) => `${y}-${String(m).padStart(2,"0")}`;
  const prev = monthBounds(month,-1).month;
  const next = monthBounds(month,1).month;
  function enabled(value: string) {
    return value >= (minimum || "2000-01") && value <= (maximum || "2099-12");
  }
  return (
    <div className="call-month">
      <div className="call-month-toolbar">
        <button type="button" className="small-button call-month-arrow" aria-label={text("Previous month","الشهر السابق")}
          disabled={!enabled(prev)} onClick={()=>onMonth(prev)}>{rtl ? "›" : "‹"}</button>
        {yearControls ? <div className="call-month-selects">
          <label><span>{text("Month","الشهر")}</span><select aria-label={text("Month","الشهر")} value={monthNumber} onChange={e=>onMonth(asMonth(year,Number(e.target.value)))}>
            {Array.from({length:12},(_,i)=><option key={i} value={i+1}>{months.format(new Date(Date.UTC(year,i,1)))}</option>)}
          </select></label>
          <label><span>{text("Year","السنة")}</span><select aria-label={text("Year","السنة")} value={year} onChange={e=>onMonth(asMonth(Number(e.target.value),monthNumber))}>
            {Array.from({length:maxYear-minYear+1},(_,i)=><option key={i} value={minYear+i}>{numeral.format(minYear+i)}</option>)}
          </select></label>
        </div> : <strong aria-live="polite">{label}</strong>}
        <button type="button" className="small-button call-month-arrow" aria-label={text("Next month","الشهر التالي")}
          disabled={!enabled(next)} onClick={()=>onMonth(next)}>{rtl ? "‹" : "›"}</button>
      </div>
      <div className="call-month-grid" aria-label={label}>
        {Array.from({length:7},(_,i)=><span key={i} className="call-weekday" aria-hidden="true">
          {weekdays.format(new Date(Date.UTC(2025,0,6+i)))}
        </span>)}
        {monthGrid(month).map(({day,inMonth})=>{
          if (!inMonth) return <span key={day} aria-hidden="true" />;
          const info=dayInfo(day);
          return <button type="button" key={day} aria-label={dates.format(new Date(day+"T00:00:00Z"))+(info ? " · " + info.detail : "")}
            aria-pressed={day===selectedDay} aria-current={day===current ? "date" : undefined}
            data-calendar-state={info?.available ? "open" : (info?.count ? "reserved" : undefined)}
            onClick={()=>onDay(day)}>
            <span>{numeral.format(Number(day.slice(-2)))}</span>
            {info?.count ? <small aria-hidden="true">{numeral.format(info.count)}</small> : <span className="call-day-empty" aria-hidden="true">&nbsp;</span>}
          </button>;
        })}
      </div>
    </div>
  );
}

export default function CallCalendar({
  value, onSelect, initialDay, initialSlot, disabled = false, id,
}: {
  value: CalendarTime | null;
  onSelect: (slot: CalendarTime | null) => void;
  initialDay?: string | null;
  initialSlot?: string | null;
  disabled?: boolean;
  id?: string;
}) {
  const heading = useId();
  const { locale, text } = useCalendarLanguage();
  const today = dubaiDay();
  const lastMonth = shiftDay(today,60).slice(0,7);
  const prefilled = initialDay && isCalendarDay(initialDay) && initialDay>=today && initialDay.slice(0,7)<=lastMonth
    ? initialDay : null;
  const [month,setMonth] = useState((prefilled ?? today).slice(0,7));
  const [day,setDay] = useState(prefilled);
  const [slots,setSlots] = useState<CalendarTime[]|null>(null);
  const [error,setError] = useState(false);
  const [reload,setReload] = useState(0);
  const dates = new Intl.DateTimeFormat(locale,{dateStyle:"full",timeZone:"UTC"});
  const times = new Intl.DateTimeFormat(locale,{hour:"numeric",minute:"2-digit",timeZone:dubaiTimezone});
  useEffect(()=>{
    let active=true;
    api<CalendarTime[]>("call-calendar",undefined,{month})
      .then(result=>{
        if (!active) return;
        setSlots(result);
        if (initialSlot && prefilled && reload===0 && month===prefilled.slice(0,7)) {
          const requested = result.find(slot=>slot.id===initialSlot && slot.status==="open" && dubaiDay(slot.starts_at)===prefilled);
          if (requested) onSelect(requested);
        }
      })
      .catch(()=>{if (active) setError(true);});
    return ()=>{active=false;};
  },[month,initialSlot,prefilled,reload,onSelect]);
  function goMonth(nextMonth: string) {
    if (disabled || nextMonth===month) return;
    setSlots(null);
    setError(false);
    setDay(null);
    setMonth(nextMonth);
  }
  const byDay = new Map<string,CalendarTime[]>();
  for (const slot of slots ?? []) {
    const date = dubaiDay(slot.starts_at);
    const entries = byDay.get(date) ?? [];
    entries.push(slot);
    byDay.set(date,entries);
  }
  const daily = day ? byDay.get(day) ?? [] : [];
  const formatTime = (slot: CalendarTime) => times.format(new Date(slot.starts_at)) + " – " + times.format(new Date(slot.ends_at));
  return (
    <section className="call-calendar" aria-labelledby={heading} id={id}>
      <h2 id={heading}>{text("Choose a date and time","اختر التاريخ والوقت")}</h2>
      <p className="micro">{text("60-minute calls · UAE time (UTC+4). The calendar shows current availability.","مكالمات لمدة ٦٠ دقيقة · توقيت الإمارات (UTC+4). يعرض التقويم الأوقات المتاحة حاليًا.")}</p>
      <div className="call-calendar-layout">
        <CalendarMonth month={month} selectedDay={day} onMonth={goMonth} onDay={nextDay=>{if (!disabled) setDay(nextDay);}}
          minimum={today.slice(0,7)} maximum={lastMonth}
          dayInfo={date=>{
            const entries = byDay.get(date);
            if (!entries?.length || date<today) return null;
            const count = entries.filter(slot=>slot.status==="open").length;
            return {count,available:count>0,detail:count ? text(`${count} open times`,`${count} أوقات متاحة`) : text("No open times","لا توجد أوقات متاحة")};
          }}/>
        <div className="call-times">
          {error ? <Notice error>{text("Calendar unavailable. Refresh to check times again.","التقويم غير متاح. حدّث الصفحة للتحقق من الأوقات مجددًا.")}</Notice>
            : !slots ? <p role="status">{text("Checking availability…","جارٍ التحقق من الأوقات المتاحة…")}</p>
              : day ? <><h3>{dates.format(new Date(day+"T00:00:00Z"))}</h3>
                {daily.length ? <ul>
                  {daily.map(slot=><li key={slot.id}>
                    <button type="button" className="call-time" aria-pressed={value?.id===slot.id}
                      disabled={disabled || slot.status!=="open" || day<today} onClick={()=>onSelect(slot)}>
                      <span dir="auto">{formatTime(slot)}</span>
                      <small>{slot.status==="open" ? text("Open","متاح") : slot.status==="reserved" ? text("Reserved","محجوز") : text("Unavailable","غير متاح")}</small>
                    </button>
                  </li>)}
                </ul> : <p>{text("No published times on this date. Try another day.","لا توجد أوقات منشورة لهذا التاريخ. اختر يومًا آخر.")}</p>}
              </> : <p>{text("Select a date to see open and reserved times.","اختر تاريخًا لعرض الأوقات المتاحة والمحجوزة.")}</p>}
          <button type="button" className="small-button" disabled={disabled || (!slots && !error)} onClick={()=>{
            setSlots(null);setError(false);setReload(n=>n+1);onSelect(null);
          }}>{text("Refresh availability","تحديث الأوقات المتاحة")}</button>
        </div>
      </div>
      {value && <p className="call-selection" role="status">
        <strong>{text("Selected","الوقت المختار")}</strong>{" "}
        {dates.format(new Date(dubaiDay(value.starts_at)+"T00:00:00Z"))} · {formatTime(value)} · {text("UAE","الإمارات")}
      </p>}
    </section>
  );
}
