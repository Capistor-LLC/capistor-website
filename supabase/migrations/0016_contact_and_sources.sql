begin;
alter table public.website_events drop constraint website_events_search_source_check;
alter table public.website_events add constraint website_events_search_source_check check (search_source in (
  'google_ads','google_referral','search','bing','direct','referral','email','whatsapp','linkedin','social','campaign','shared_link','ai_referral','qr','github','fiverr'
));
-- Existing notifications keep their original clock. Future feedback waits three full days.
alter table public.notification_outbox add column not_before timestamptz;
update public.notification_outbox set not_before=created_at;
alter table public.notification_outbox alter column not_before set default now(), alter column not_before set not null;
create index outbox_due on public.notification_outbox (not_before) where channel='email' and status in ('queued','failed');
create or replace function public.queue_order_completion_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='completed' and new.payment_status='paid'
    and (old.status<>'completed' or old.payment_status<>'paid')
    and not exists(select 1 from public.order_feedback where order_id=new.id) then
    insert into public.notification_outbox(order_id,recipient_user_id,channel,template_key,payload,not_before)
      values(new.id,new.client_id,'email','order_completed_feedback','{}'::jsonb,now()+interval '72 hours')
      on conflict (order_id) where channel='email' and template_key='order_completed_feedback'
      do update set not_before=excluded.not_before
        where notification_outbox.status='queued' and notification_outbox.attempts=0;
  end if;
  return new;
end $$;
create function public.stop_feedback_reminder() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.notification_outbox set status='cancelled', last_error=''
    where order_id=new.order_id and channel='email' and template_key='order_completed_feedback'
    and status in ('queued','failed') and (not (payload ? 'email_started_at') or payload->>'safe_retry'='true');
  return new;
end $$;
revoke all on function public.stop_feedback_reminder() from public,anon,authenticated;
create trigger feedback_received after insert on public.order_feedback for each row execute function public.stop_feedback_reminder();
commit;
