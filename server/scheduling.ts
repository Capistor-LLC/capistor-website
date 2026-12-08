import { randomUUID } from 'node:crypto';
import type { Context } from './auth.js';
import { check } from './runtime.js';
import { HttpError, id } from './policy.js';
import { z } from 'zod';
import { consultationSlug, dubaiDay, dubaiTime, monthBounds, type CalendarTime, type CallReservation } from '../src/commerce/consultation.js';

// Dubai has a fixed UTC+4 offset. Hourly starts leave a 15-minute buffer.
export function dailyConsultationSlots(now: Date, days = 30) {
  const dubai = new Date(now.getTime() + 4 * 3600000);
  const midnight = Date.UTC(dubai.getUTCFullYear(), dubai.getUTCMonth(), dubai.getUTCDate()) - 4 * 3600000;
  const slots = [];
  for (let day = 0; day < days; day++) {
    for (let hour = 10; hour <= 20; hour++) {
      const start = midnight + day * 86400000 + hour * 3600000;
      // Keep at least 24 hours' notice for newly generated appointments.
      if (start < now.getTime() + 86400000) continue;
      slots.push({starts_at:new Date(start).toISOString(), ends_at:new Date(start + 45 * 60000).toISOString()});
    }
  }
  return slots;
}

export async function replenishConsultationSlots(db: Context['db']) {
  if (process.env.CONSULTATION_SCHEDULE !== 'daily-10-21-dubai') return;
  const owner = check(await db.from('staff_members').select('user_id').eq('role','owner').eq('active',true).order('created_at').limit(1).maybeSingle());
  if (!owner) return;
  const slots = dailyConsultationSlots(new Date());
  // Existing booked or blocked slots must never reopen on a scheduler retry.
  if (slots.length) check(await db.rpc('publish_calendar_slots',{p_actor:owner.user_id,p_entries:slots}));
}

export function newMeetingUrl() {
  // A room bearer link contains no customer name, order reference or project data.
  return `https://meet.jit.si/Capistor-${randomUUID()}`;
}

export async function prepareAppointmentMeeting(db: Context['db'], appointmentId: string) {
  if (process.env.MEETING_PROVIDER !== 'jitsi') return;
  // Never replace a staff-supplied URL or regenerate a room on a booking retry.
  check(await db.from('appointments').update({meeting_url:newMeetingUrl(),updated_at:new Date().toISOString()})
    .eq('id',appointmentId).eq('meeting_url','').eq('status','scheduled'));
}


export function calendarRange(month: string | null) {
  try {
    const bounds = monthBounds(month || dubaiDay().slice(0, 7));
    return {
      start: dubaiTime(bounds.first + 'T00:00'),
      end: dubaiTime(bounds.after + 'T00:00'),
    };
  } catch {
    throw new HttpError(400, 'Choose a valid calendar month.');
  }
}

export async function callCalendar(db: Context['db'], month: string | null): Promise<CalendarTime[]> {
  const range = calendarRange(month);
  return check(await db.rpc('calendar_slots', {p_from:range.start,p_to:range.end,p_minutes:60}));
}

export async function selectedCall(ctx: Context, orderId: string): Promise<CallReservation | null> {
  // The caller already loaded and authorized the order.
  return check(await ctx.db.from('call_reservations').select('slot_id,starts_at,ends_at,expires_at,state')
    .eq('order_id',orderId).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1).maybeSingle());
}

export function callBookingConflict(error: { code?: string; message?: string } | null) {
  if (error?.code === 'P0001') {
    if (error.message === 'Checkout holds this time')
      throw new HttpError(409, 'Your time is held by an open checkout. Continue it or return after it expires.');
    if (error.message === 'Another consultation is reserved')
      throw new HttpError(409, 'You already have a consultation time reserved. Open that order in your workspace.');
    if (error.message === 'Time no longer available' || error.message === 'Choose a new consultation time')
      throw new HttpError(409, 'This time is no longer available. Refresh the calendar and choose another time.');
  }
}

export async function changeSelectedCall(ctx: Context, body: unknown) {
  const input=z.object({order_id:id,slot_id:id}).strict().parse(body);
  const result=await ctx.db.rpc('choose_call_slot', {p_order:input.order_id,p_client:ctx.user.id,p_slot:input.slot_id});
  callBookingConflict(result.error);
  check(result);
  return {ok:true};
}

export async function callPaymentOptions(db: Context['db'], attemptId: string) {
  const hold = check(await db.from('call_reservations').select('expires_at,state')
    .eq('payment_attempt_id',attemptId).maybeSingle());
  if (!hold || hold.state !== 'checkout')
    throw new HttpError(409, 'The consultation checkout is no longer available. Choose a time again.');
  return {expiresAt:Math.floor(Date.parse(hold.expires_at)/1000)};
}

export async function prepareConfirmedCall(db: Context['db'], orderId: string) {
  const order = check(await db.from('client_orders').select('item_snapshot,payment_status')
    .eq('id',orderId).maybeSingle());
  if (order?.item_snapshot?.slug !== consultationSlug || order.payment_status !== 'paid') return;
  const appointment = check(await db.from('appointments').select('id,meeting_url,status').eq('order_id',orderId).maybeSingle());
  if (appointment?.status === 'scheduled' && !appointment.meeting_url)
    await prepareAppointmentMeeting(db,appointment.id);
}


export async function refreshCallCalendar(db: Context['db']) {
  check(await db.rpc('expire_call_selections'));
  if (process.env.MEETING_PROVIDER !== 'jitsi') return;
  // Restore rooms for any recent confirmed appointments whose initial callback
  // finished settlement but did not finish attaching a room.
  const upcoming = check(await db.from('appointments').select('id,client_orders!inner(item_snapshot)')
    .eq('client_orders.item_snapshot->>slug',consultationSlug).eq('status','scheduled').eq('meeting_url','').gte('starts_at',new Date().toISOString())
    .order('starts_at').limit(20));
  for (const appointment of upcoming) await prepareAppointmentMeeting(db,appointment.id);
}
