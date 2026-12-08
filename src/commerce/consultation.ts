export const consultationSlug = "engineering-consultation";
export const dubaiTimezone = "Asia/Dubai";
const dayMs = 86400_000;
const uaeOffset = 4 * 3600_000;
export type CalendarTime = { id: string; starts_at: string; ends_at: string; status: "open" | "reserved" | "unavailable" };
export type CallReservation = {
  slot_id: string; starts_at: string; ends_at: string; expires_at: string;
  state: "selected" | "checkout" | "booked" | "released";
};

export function dubaiDay(value: Date | string = new Date()) {
  return new Date(new Date(value).getTime() + uaeOffset).toISOString().slice(0, 10);
}

export function isCalendarDay(value: string) {
  if (!/^20\d{2}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function shiftDay(day: string, amount: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + amount * dayMs).toISOString().slice(0, 10);
}

export function dubaiTime(local: string) {
  return new Date(local + "+04:00").toISOString();
}

export function monthBounds(month: string, shift = 0) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw Error("Invalid calendar month");
  const [year, number] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, number - 1 + shift, 1)).toISOString().slice(0, 10);
  const after = new Date(Date.UTC(year, number + shift, 1)).toISOString().slice(0, 10);
  return { first, after, month: first.slice(0, 7) };
}

export function monthGrid(month: string) {
  const { first, after } = monthBounds(month);
  // Start on Monday in both languages, keeping each date button in order.
  const before = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7;
  const days = (Date.parse(after + "T00:00:00Z") - Date.parse(first + "T00:00:00Z")) / dayMs;
  const cells = Math.ceil((before + days) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => ({
    day: shiftDay(first, i - before),
    inMonth: i >= before && i < before + days,
  }));
}
