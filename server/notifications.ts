import { checkpointEmail } from "./checkpoints.js";
import type { Context } from './auth.js';
import { staffRole } from './auth.js';
import { check } from './runtime.js';
import { HttpError, id } from './policy.js';
import { appOrigin } from './environment.js';
import { prepareAppointmentMeeting } from './scheduling.js';

import { connectZoho, sendZoho, sender, emailReadiness, ConnectionFailure } from "./zoho.js";
export { emailReadiness } from "./zoho.js";

export async function verifyMailbox(ctx: Context) {
  staffRole(ctx, ["owner", "admin"]);
  const allowed = check(await ctx.db.rpc("consume_api_limit", {
    p_key:"verify-zoho:"+ctx.user.id, p_limit:3, p_seconds:300,
  }));
  if (!allowed) throw new HttpError(429, "Please wait five minutes before checking the mailbox again.");
  try {
    const mailer = await connectZoho();
    await mailer.close();
    return {ok:true};
  } catch {
    throw new HttpError(502, "Zoho sign-in failed. Check the mailbox app password and SMTP settings.");
  }
}

export async function listNotifications(ctx: Context) {
  staffRole(ctx, ['owner', 'admin', 'support']);
  return {
    ...emailReadiness(),
    canVerify:ctx.role==="owner" || ctx.role==="admin",
    items: check(await ctx.db.from('notification_outbox')
      .select('id,order_id,channel,template_key,status,attempts,last_error,created_at,sent_at')
      .order('created_at', {ascending:false}).limit(200)),
  };
}
export function appointmentEmail(reference: string, orderId: string, origin: string) {
  return {
    subject: `Your Capistor consultation · ${reference}`,
    text: `Your consultation is booked. Open your order workspace to review the current date, time and joining link, or download the calendar event.\n\n${origin}/portal/orders/${orderId}\n\nPlease sign in with the account used for your order. If you need help, use the conversation or support section in that order.\n\nCapistor Technologies`,
  };
}
// The immutable checkpoint is the draft. Only an explicit approval puts it
// in the delivery outbox, where its event ID also deduplicates repeated clicks.
export async function approveCheckpointEmail(ctx: Context, input: {order_id: string; event_id: string}) {
  staffRole(ctx, ["owner", "admin"]);
  if (!emailReadiness().configured || !emailReadiness().sendingEnabled)
    throw new HttpError(409, "Connect the verified Zoho mailbox before approval.");
  const event = check(await ctx.db.from("order_events").select("id,title")
    .eq("id",input.event_id).eq("order_id",input.order_id).eq("kind","checkpoint").maybeSingle());
  if (!event) throw new HttpError(404, "Checkpoint not found");
  const order = check(await ctx.db.from("client_orders").select("id,reference,client_id,payment_status,status")
    .eq("id",input.order_id).single());
  if (order.payment_status !== "paid" || order.status === "cancelled")
    throw new HttpError(409, "This project is no longer eligible for email.");
  check(await ctx.db.from("notification_outbox").upsert({
    id: event.id, order_id: order.id, recipient_user_id: order.client_id,
    channel: "email", template_key: "checkpoint_reached",
    payload: { approved_by: ctx.user.id, approved_at: new Date().toISOString(), draft: checkpointEmail(order,event.title) },
  }, {onConflict:"id",ignoreDuplicates:true}));
  return deliverNotification(ctx, event.id);
}

export async function sendNotification(ctx: Context, notificationId: unknown) {
  staffRole(ctx, ['owner', 'admin', 'support']);
  return deliverNotification(ctx, notificationId);
}

// Internal dispatcher: public endpoints still require staff permission. Booking
// invokes it only after ownership and payment have been checked transactionally.
async function deliverNotification(ctx: Pick<Context, 'db'>, notificationId: unknown) {
  const readiness = emailReadiness();
  if (!readiness.configured) throw new HttpError(409, 'Connect the verified Zoho Mail account first');
  if (!readiness.sendingEnabled) throw new HttpError(409, 'External email sending is disabled in this sandbox');
  const row = check(await ctx.db.from('notification_outbox').select('*').eq('id', id.parse(notificationId)).single());
  if (row.status === 'sent') return {ok:true};
  if (!['queued','failed'].includes(row.status) || row.channel !== 'email' || !['appointment_booked', 'appointment_rescheduled', 'staff_appointment_booked', 'digital_delivery', 'checkpoint_reached', 'order_completed_feedback'].includes(row.template_key))
    throw new HttpError(409, 'This notification cannot be sent by this email dispatcher');
  const started = row.payload.email_started_at;
  if (started && !row.payload.safe_retry)
    throw new HttpError(409, 'Check Zoho Sent before any further action. This delivery may have succeeded.');
  if (row.attempts >= 3) throw new HttpError(409, 'Three attempts reached. Review the email provider record before taking further action');
  const order = check(await ctx.db.from('client_orders').select('id,reference,client_id,payment_status,status').eq('id', row.order_id).single());
  if (order.payment_status !== 'paid' || order.status === 'cancelled') throw new HttpError(409, 'Notification paid order is no longer valid');
  if (row.template_key === "order_completed_feedback" && order.status !== "completed")
    throw new HttpError(409, "The order is no longer complete");
  const staffNotice = row.template_key === 'staff_appointment_booked';
  if (staffNotice) {
    const recipient = check(await ctx.db.from('staff_members').select('user_id').eq('user_id',row.recipient_user_id).eq('active',true).eq('role','owner').maybeSingle());
    if (!recipient) throw new HttpError(409, 'Notification staff recipient is no longer authorized');
  } else if (order.client_id !== row.recipient_user_id) throw new HttpError(409, 'Notification recipient is no longer valid');
  if (row.template_key === 'appointment_booked' || row.template_key === 'appointment_rescheduled' || staffNotice) {
    const appointment = check(await ctx.db.from('appointments').select('id,status').eq('order_id',order.id).single());
    if (appointment.status !== 'scheduled') throw new HttpError(409, 'This appointment is no longer scheduled');
  }
  const {data,error} = await ctx.db.auth.admin.getUserById(row.recipient_user_id);
  if (error || !data.user?.email || !data.user.email_confirmed_at) throw new HttpError(409, 'A verified recipient email is required');
  const checkpoint = row.template_key === "checkpoint_reached";
  if (checkpoint && (!row.payload.approved_by || !row.payload.draft))
    throw new HttpError(409, "Review and approve this checkpoint email first.");
  if (row.payload.email_message && row.payload.email_message.to[0] !== data.user.email)
    throw new HttpError(409, "Recipient changed. Review the delivery record.");
  const message = row.payload.email_message || (checkpoint ? {
    ...row.payload.draft, to: [data.user.email],
  } : {
    from: sender, to: [data.user.email],
    ...(row.template_key === 'appointment_rescheduled' ? {
      subject: `Your Capistor consultation time changed · ${order.reference}`,
      text: `The consultation for order ${order.reference} has been rescheduled. Sign in to see the updated time and joining link and download the new calendar event. Replace any copy of the old event you imported.\n\n${appOrigin()}/portal/orders/${order.id}\n\nCapistor Technologies`,
    } : row.template_key === "order_completed_feedback" ? completionFeedbackEmail(order.reference, order.id, appOrigin()) : (staffNotice ? staffAppointmentEmail : row.template_key === 'digital_delivery' ? digitalDeliveryEmail : appointmentEmail)(order.reference, order.id, appOrigin())),
  });
  // SMTP has no idempotency key. Claim once and retry only when connection
  // or authentication failed before any message could be submitted.
  const payload = {...row.payload, email_started_at:new Date().toISOString(),
    email_message:{...message,from:sender}, safe_retry:false};
  const claimed = check(await ctx.db.from('notification_outbox').update({
    attempts: row.attempts + 1, payload,
    last_error: 'Waiting for Zoho Mail. Check Sent if this status persists.',
  }).eq('id',row.id).eq('attempts',row.attempts).in('status',['queued','failed']).select('id').maybeSingle());
  if (!claimed) throw new HttpError(409, 'Another request is processing this notification. Refresh its status');
  try {
    await sendZoho(row.id,payload.email_message);
    check(await ctx.db.from('notification_outbox').update({status:'sent',sent_at:new Date().toISOString(),
      last_error:''}).eq('id',row.id));
    return {ok:true};
  } catch (error) {
    const safe = error instanceof ConnectionFailure;
    const reason = safe ? "Zoho connection or sign-in failed before submission." :
      "Delivery uncertain. Check Zoho Sent before contacting the client again.";
    check(await ctx.db.from('notification_outbox').update({status:'failed',last_error:reason,
      payload:{...payload,safe_retry:safe}}).eq('id',row.id).neq('status','sent'));
    throw new HttpError(502,reason);
  }
}

export function completionFeedbackEmail(reference: string, orderId: string, origin: string) {
  return {
    subject: `How was your Capistor order? · ${reference}`,
    text: `Thank you for working with Capistor. Order ${reference} is complete. Your files, updates and conversation are available in the order workspace.

If you have a moment, please rate your experience from 1 to 5 stars and tell us what went well or what could improve. Feedback is optional and shared privately with Capistor unless you give us permission to quote it.

${origin}/portal/orders/${orderId}?tab=feedback#order-feedback

Thank you,
Shoaib Mustafa
Capistor Technologies`,
  };
}

export async function dispatchBookedOrderEmail(ctx: Context, orderId: string) {
  const readiness = emailReadiness();
  if (!readiness.configured || !readiness.sendingEnabled) return;
  const rows = check(await ctx.db.from('notification_outbox').select('id')
    .eq('order_id',orderId).eq('recipient_user_id',ctx.user.id)
    .eq('channel','email').eq('template_key','appointment_booked')
    .in('status',['queued','failed']).lt('attempts',3).limit(1));
  for (const row of rows) {
    try { await deliverNotification(ctx,row.id); }
    catch { console.warn('Appointment email remains in the staff notification queue'); }
  }
}

export function digitalDeliveryEmail(reference: string, orderId: string, origin: string) {
  return {
    subject: `Thank you for your order · Your Capistor downloads are ready · ${reference}`,
    text: `Thank you for your order. We’ve confirmed payment for ${reference}. Your files are ready to download.

${origin}/portal/orders/${orderId}?tab=files

Please sign in with the account used for this purchase. Your files remain available in your purchase history. For questions or revision requests, open History in your order.

Shoaib Mustafa
Capistor Technologies`,
  };
}

// Called only after authoritative payment settlement. One stable outbox record
// per order survives webhook retries, including when email is not configured yet.
export async function dispatchDigitalDeliveryEmail(db: Context['db'], orderId: string) {
  const order = check(await db.from('client_orders').select('id,client_id,payment_status,item_snapshot').eq('id', orderId).single());
  if (order.payment_status !== 'paid' || order.item_snapshot.kind !== 'digital') return;
  check(await db.from('notification_outbox').upsert({
    id: order.id, order_id: order.id, recipient_user_id: order.client_id,
    channel: 'email', template_key: 'digital_delivery', payload: {},
  }, {onConflict:'id', ignoreDuplicates:true}));
  const readiness = emailReadiness();
  if (!readiness.configured || !readiness.sendingEnabled) return;
  try { await deliverNotification({db}, order.id); }
  catch { console.warn('Digital delivery email remains in the staff notification queue'); }
}

export function staffAppointmentEmail(reference: string, _orderId: string, origin: string) {
  return {
    subject: `Consultation booked · ${reference}`,
    text: `A paid consultation has been booked. Review the date, time and private joining link in your staff calendar.\n\n${origin}/staff\n\nFor Jitsi calls, open the joining link before the appointment and sign in as the host. Admit only the expected client. Do not forward the room link.\n\nCapistor Technologies`,
  };
}

export async function dispatchStaffAppointmentEmail(ctx: Context, orderId: string, appointmentId: string) {
  const owner = check(await ctx.db.from('staff_members').select('user_id').eq('role','owner').eq('active',true).order('created_at').limit(1).maybeSingle());
  if (!owner) return;
  // The appointment UUID is a stable key across booking retries.
  check(await ctx.db.from('notification_outbox').upsert({id:appointmentId,order_id:orderId,
    recipient_user_id:owner.user_id,channel:'email',template_key:'staff_appointment_booked',payload:{appointment_id:appointmentId}},
    {onConflict:'id',ignoreDuplicates:true}));
  if (emailReadiness().configured && emailReadiness().sendingEnabled) {
    try { await deliverNotification(ctx,appointmentId); }
    catch { console.warn('Owner booking email remains in the notification queue'); }
  }
}

export async function retryPendingNotifications(db: Context['db']) {
  if (!emailReadiness().configured || !emailReadiness().sendingEnabled) return;
  const rows = check(await db.from('notification_outbox').select('id,payload,template_key')
    .eq('channel','email').in('template_key',['appointment_booked','appointment_rescheduled','staff_appointment_booked','digital_delivery','checkpoint_reached','order_completed_feedback'])
    .in('status',['queued','failed']).lt('attempts',3)
    .gte('created_at',new Date(Date.now()-23*3600000).toISOString()).order('created_at').limit(25));
  for (const row of rows) {
    const started = row.payload.email_started_at;
    if (started && !row.payload.safe_retry) continue;
    try {
      if (row.payload.appointment_id) await prepareAppointmentMeeting(db,row.payload.appointment_id);
      await deliverNotification({db},row.id);
    } catch { console.warn('Queued email requires retry or staff review'); }
  }
}
