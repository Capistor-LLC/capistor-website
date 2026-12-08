begin;

insert into public.shop_items (
  id, slug, title, kind, category, summary, description, price_minor, currency,
  tax_mode, tax_bps, delivery_days, revision_limit, scope, exclusions, version,
  published, checkout_enabled, requires_quote, agreement_required, booking_required
) values (
  '00000000-0000-4000-8000-000000000009', 'engineering-consultation',
  'One-hour engineering consultation', 'service', 'ENGINEERING CONSULTATION',
  'Bring one focused hardware question to a 60-minute call with an engineer.',
  'Tell us what you are building, what is blocking you and the decision you want to make. Choose a UAE time before paying. Your confirmed time and joining link appear in your order workspace.',
  6000, 'USD', 'none', 0, 0, 0,
  'One 60-minute video call; discussion of the question you submit when ordering; practical next steps discussed on the call.',
  'Written engineering reports, design work, testing and follow-up sessions are separate services.',
  '1.0', true, true, false, false, true
) on conflict (slug) do nothing;

create table public.call_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.client_orders(id),
  client_id uuid not null references auth.users(id),
  slot_id uuid not null references public.availability_slots(id),
  payment_attempt_id uuid unique references public.payment_attempts(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at - starts_at = interval '1 hour'),
  expires_at timestamptz not null,
  state text not null default 'selected' check (state in ('selected','checkout','booked','released')),
  release_reason text not null default '',
  created_at timestamptz not null default now()
);
create unique index call_reservation_per_unpaid_order on public.call_reservations(order_id) where state in ('selected','checkout');
create index call_reservation_due on public.call_reservations(expires_at) where state in ('selected','checkout');
create index call_reservation_by_client on public.call_reservations(client_id) where state in ('selected','checkout');
alter table public.call_reservations enable row level security;
revoke all on public.call_reservations from public, anon, authenticated;
grant select on public.call_reservations to service_role;

alter table public.availability_slots add column call_reservation_id uuid references public.call_reservations(id);
create index slot_reservation on public.availability_slots(call_reservation_id) where call_reservation_id is not null;

-- Reuse a future slot released by a cancelled appointment. Keeping the date
-- and slot reference in the old record preserves appointment history.
alter table public.appointments drop constraint appointments_slot_id_key;
create unique index consultation_active_slot on public.appointments(slot_id) where status='scheduled';

create function public.lock_call_calendar()
returns void language sql security definer set search_path='' as $$
  select pg_catalog.pg_advisory_xact_lock(19472613, 601599);
$$;

create function public.is_hourly_call_start(p_start timestamptz)
returns boolean language sql immutable set search_path='' as $$
  select date_trunc('hour', p_start at time zone 'Asia/Dubai') = p_start at time zone 'Asia/Dubai'
    and extract(hour from p_start at time zone 'Asia/Dubai') between 10 and 20;
$$;

create function public.calendar_interval_busy(p_start timestamptz, p_end timestamptz, p_skip_appointment uuid default null)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.appointments a
      where a.status='scheduled' and a.id is distinct from p_skip_appointment
        and a.starts_at<p_end and a.ends_at>p_start)
    or exists(select 1 from public.project_meetings m
      where m.status='scheduled' and m.starts_at<p_end and m.ends_at>p_start)
    or exists(select 1 from public.call_reservations r
      where (r.state='checkout' or (r.state='selected' and r.expires_at>clock_timestamp()))
        and r.starts_at<p_end and r.ends_at>p_start);
$$;

create function public.release_call_reservation(p_id uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.call_reservations set state='released',release_reason=p_reason where id=p_id and state in ('selected','checkout','booked');
  update public.availability_slots set status='open',call_reservation_id=null where call_reservation_id=p_id;
end;
$$;

create function public.expire_call_selections()
returns integer language plpgsql security definer set search_path='' as $$
declare r record; cleared integer := 0;
begin
  perform public.lock_call_calendar();
  for r in select id from public.call_reservations where state='selected' and expires_at<=clock_timestamp() loop
    perform public.release_call_reservation(r.id,'selection expired');
    cleared := cleared+1;
  end loop;
  return cleared;
end;
$$;

create function public.calendar_slots(p_from timestamptz,p_to timestamptz,p_minutes integer)
returns table(id uuid,starts_at timestamptz,ends_at timestamptz,status text)
language plpgsql security definer set search_path='' as $$
begin
  if p_from is null or p_to is null or p_from>=p_to or p_to-p_from>interval '35 days' or p_minutes not in (45,60)
    then raise exception 'Invalid calendar range'; end if;
  if p_minutes=60 and not exists(select 1 from public.shop_items
    where slug='engineering-consultation' and published and checkout_enabled) then return; end if;
  return query
    select s.id, s.starts_at, (s.starts_at + make_interval(mins=>p_minutes)),
      case
        when s.status='blocked' then 'unavailable'
        when s.starts_at<clock_timestamp()+make_interval(mins=>case when p_minutes=60 then 75 else 0 end) then 'unavailable'
        when public.calendar_interval_busy(s.starts_at,s.starts_at+make_interval(mins=>p_minutes))
          or exists(select 1 from public.availability_slots b left join public.call_reservations r on r.id=b.call_reservation_id
            where b.starts_at<s.starts_at+make_interval(mins=>p_minutes) and b.ends_at>s.starts_at
              and b.status<>'open' and not coalesce(r.state='selected' and r.expires_at<=clock_timestamp(),false))
        then 'reserved' else 'open' end
    from public.availability_slots s
    where s.starts_at>=p_from and s.starts_at<p_to
      and s.ends_at-s.starts_at=interval '45 minutes'
      and (p_minutes=45 or public.is_hourly_call_start(s.starts_at))
    order by s.starts_at,s.id;
end;
$$;

create function public.choose_call_slot(p_order uuid,p_client uuid,p_slot uuid)
returns public.call_reservations language plpgsql security definer set search_path='' as $$
declare o public.client_orders; s public.availability_slots; r public.call_reservations; finish timestamptz;
begin
  select * into o from public.client_orders where id=p_order and client_id=p_client for update;
  if not found or o.item_snapshot->>'slug' is distinct from 'engineering-consultation' or o.status<>'awaiting_payment'
    or o.payment_status not in ('unpaid','pending') then raise exception 'Consultation unavailable'; end if;
  perform public.lock_call_calendar();
  perform public.expire_call_selections();
  select * into r from public.call_reservations where order_id=p_order and state in ('selected','checkout');
  if r.state='checkout' then raise exception 'Checkout holds this time'; end if;
  if r.id is not null and r.slot_id=p_slot then return r; end if;
  if r.id is not null then perform public.release_call_reservation(r.id,'time changed'); end if;
  if exists(select 1 from public.call_reservations where client_id=p_client and state in ('selected','checkout') and ends_at>clock_timestamp())
    then raise exception 'Another consultation is reserved'; end if;
  select * into s from public.availability_slots where id=p_slot;
  if not found or s.ends_at-s.starts_at<>interval '45 minutes' or not public.is_hourly_call_start(s.starts_at)
    or s.starts_at<clock_timestamp()+interval '75 minutes' then raise exception 'Time no longer available'; end if;
  finish := s.starts_at+interval '1 hour';
  if public.calendar_interval_busy(s.starts_at,finish)
    or exists(select 1 from public.availability_slots where starts_at<finish and ends_at>s.starts_at and status<>'open')
    then raise exception 'Time no longer available'; end if;
  insert into public.call_reservations(order_id,client_id,slot_id,starts_at,ends_at,expires_at)
    values(p_order,p_client,p_slot,s.starts_at,finish,clock_timestamp()+interval '15 minutes') returning * into r;
  update public.availability_slots set status='held',call_reservation_id=r.id where starts_at<finish and ends_at>s.starts_at;
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_client,'appointment','Consultation time selected',
    to_char(s.starts_at at time zone 'Asia/Dubai','DD Mon YYYY HH24:MI')||' UAE · Confirmed after payment');
  return r;
end;
$$;

create function public.create_call_order_bundle(p_order jsonb,p_documents jsonb,p_files uuid[],p_slot uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare order_id uuid;
begin
  if p_order->'item_snapshot'->>'slug' is distinct from 'engineering-consultation'
    or p_order->>'currency' is distinct from 'USD'
    or (p_order->>'total_minor')::integer is distinct from 6000
    or length(btrim(p_order->>'brief'))<30
    or p_slot is null then raise exception 'Consultation details required'; end if;
  order_id := public.create_order_bundle(p_order,p_documents,p_files);
  perform public.choose_call_slot(order_id,(p_order->>'client_id')::uuid,p_slot);
  return order_id;
end;
$$;

-- Both standard and promotion payment reservations pass through this gate.
-- A provider attempt owns the time until Stripe confirms expiry or settlement.
create function public.attach_call_checkout()
returns trigger language plpgsql security definer set search_path='' as $$
declare r public.call_reservations;
begin
  if not exists(select 1 from public.client_orders where id=new.order_id and item_snapshot->>'slug'='engineering-consultation')
    then return new; end if;
  if new.provider<>'stripe' then raise exception 'Stripe required for reserved consultations'; end if;
  perform public.lock_call_calendar();
  select * into r from public.call_reservations where order_id=new.order_id and state='selected'
    and expires_at>clock_timestamp() and starts_at>clock_timestamp()+interval '60 minutes';
  if not found then raise exception 'Choose a new consultation time'; end if;
  update public.call_reservations set state='checkout',payment_attempt_id=new.id,
    expires_at=date_trunc('second',clock_timestamp())+interval '45 minutes' where id=r.id;
  return new;
end;
$$;

create trigger attach_call_checkout after insert on public.payment_attempts for each row execute function public.attach_call_checkout();

create function public.release_expired_call_checkout()
returns trigger language plpgsql security definer set search_path='' as $$
declare r public.call_reservations;
begin
  if new.provider='stripe' and new.state='expired' and old.state is distinct from 'expired' and new.external_id is not null then
    select * into r from public.call_reservations where payment_attempt_id=new.id and state='checkout';
    if r.id is not null then
      perform public.lock_call_calendar();
      perform public.release_call_reservation(r.id,'Stripe checkout expired');
    end if;
  end if;
  return new;
end;
$$;

create trigger release_expired_call_checkout after update of state on public.payment_attempts
for each row execute function public.release_expired_call_checkout();

create function public.confirm_paid_call()
returns trigger language plpgsql security definer set search_path='' as $$
declare r public.call_reservations; a uuid;
begin
  if new.item_snapshot->>'slug' is distinct from 'engineering-consultation' or new.payment_status<>'paid'
    or old.payment_status='paid' or exists(select 1 from public.appointments where order_id=new.id)
    then return new; end if;
  perform public.lock_call_calendar();
  select h.* into r from public.call_reservations h join public.payment_attempts p on p.id=h.payment_attempt_id
    where h.order_id=new.id and h.state='checkout' and p.provider='stripe' and p.state='paid' and p.external_id is not null;
  if not found then raise exception 'Paid consultation reservation requires review'; end if;
  update public.call_reservations set state='booked' where id=r.id;
  update public.availability_slots set status='booked' where call_reservation_id=r.id;
  insert into public.appointments(order_id,slot_id,client_id,starts_at,ends_at,timezone)
    values(new.id,r.slot_id,new.client_id,r.starts_at,r.ends_at,'Asia/Dubai') returning id into a;
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(new.id,new.client_id,'appointment','Consultation scheduled',
    to_char(r.starts_at at time zone 'Asia/Dubai','DD Mon YYYY HH24:MI')||' – '||to_char(r.ends_at at time zone 'Asia/Dubai','HH24:MI')||' UAE');
  insert into public.notification_outbox(order_id,recipient_user_id,channel,template_key,payload) values
    (new.id,new.client_id,'email','appointment_booked',jsonb_build_object('appointment_id',a)),
    (new.id,new.client_id,'workspace','appointment_booked',jsonb_build_object('appointment_id',a));
  return new;
end;
$$;

create trigger confirm_paid_call after update of payment_status on public.client_orders
for each row execute function public.confirm_paid_call();

create function public.publish_calendar_slots(p_actor uuid,p_entries jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare saved integer;
begin
  perform public.lock_call_calendar();
  insert into public.availability_slots(starts_at,ends_at,created_by)
  select e.starts_at,e.ends_at,p_actor
  from jsonb_to_recordset(p_entries) as e(starts_at timestamptz,ends_at timestamptz)
  where e.starts_at>clock_timestamp() and e.ends_at>e.starts_at and not public.calendar_interval_busy(e.starts_at,e.ends_at)
    and not exists(select 1 from public.availability_slots s where s.starts_at<e.ends_at and s.ends_at>e.starts_at)
  on conflict(starts_at,ends_at) do nothing;
  get diagnostics saved=row_count;
  return saved;
end;
$$;

create function public.add_calendar_slot(p_actor uuid,p_start timestamptz,p_end timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare s uuid;
begin
  perform public.lock_call_calendar();
  if p_start is null or p_end is null or p_end<=p_start or p_start<=clock_timestamp()
    or public.calendar_interval_busy(p_start,p_end)
    or exists(select 1 from public.availability_slots where starts_at<p_end and ends_at>p_start)
    then raise exception 'Time overlaps the calendar'; end if;
  insert into public.availability_slots(starts_at,ends_at,created_by) values(p_start,p_end,p_actor) returning id into s;
  return s;
end;
$$;

create function public.set_calendar_slot(p_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
declare s public.availability_slots;
begin
  perform public.lock_call_calendar();
  perform public.expire_call_selections();
  select * into s from public.availability_slots where id=p_id and starts_at>clock_timestamp() and status in ('open','blocked');
  if not found or p_status not in ('open','blocked') or public.calendar_interval_busy(s.starts_at,s.ends_at) then return false; end if;
  update public.availability_slots set status=p_status where id=p_id;
  return true;
end;
$$;

create or replace function public.book_consultation(p_order uuid,p_slot uuid,p_user uuid,p_timezone text)
returns uuid language plpgsql security definer set search_path='' as $$
declare o public.client_orders; s public.availability_slots; a uuid;
begin
  select * into o from public.client_orders where id=p_order for update;
  if not found or o.client_id<>p_user or o.payment_status<>'paid' or not coalesce((o.item_snapshot->>'booking_required')::boolean,false)
    then raise exception 'Paid consultation order required'; end if;
  select id into a from public.appointments where order_id=p_order;
  if found then return a; end if;
  if o.item_snapshot->>'slug'='engineering-consultation' then raise exception 'The confirmed time is pending provider reconciliation'; end if;
  perform public.lock_call_calendar();
  perform public.expire_call_selections();
  select * into s from public.availability_slots where id=p_slot;
  if not found or s.status<>'open' or s.starts_at<=clock_timestamp() or public.calendar_interval_busy(s.starts_at,s.ends_at)
    then raise exception 'Time is no longer available'; end if;
  update public.availability_slots set status='booked' where id=s.id;
  insert into public.appointments(order_id,slot_id,client_id,starts_at,ends_at,timezone)
    values(o.id,s.id,o.client_id,s.starts_at,s.ends_at,p_timezone) returning id into a;
  insert into public.order_events(order_id,actor_id,kind,title,detail)
    values(o.id,p_user,'appointment','Consultation scheduled',s.starts_at::text||' to '||s.ends_at::text||' · '||p_timezone);
  insert into public.notification_outbox(order_id,recipient_user_id,channel,template_key,payload) values
    (o.id,o.client_id,'email','appointment_booked',jsonb_build_object('appointment_id',a)),
    (o.id,o.client_id,'workspace','appointment_booked',jsonb_build_object('appointment_id',a));
  return a;
end;
$$;

create or replace function public.change_consultation(p_id uuid,p_actor uuid,p_status text,p_slot uuid,p_url text,p_notes text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointments; s public.availability_slots; o public.client_orders; finish timestamptz; held uuid;
begin
  select * into o from public.client_orders where id=(select order_id from public.appointments where id=p_id) for update;
  select * into a from public.appointments where id=p_id for update;
  if not found then return false; end if;
  perform public.lock_call_calendar();
  perform public.expire_call_selections();
  if p_slot is not null then
    if o.payment_status<>'paid' or a.status not in ('scheduled','cancelled') or p_status<>'scheduled'
      then return false; end if;
    select * into s from public.availability_slots where id=p_slot;
    if not found or s.status<>'open' or s.starts_at<=clock_timestamp() then return false; end if;
    if o.item_snapshot->>'slug'='engineering-consultation' then
      if not public.is_hourly_call_start(s.starts_at) or s.ends_at-s.starts_at<>interval '45 minutes' then return false; end if;
      finish:=s.starts_at+interval '1 hour';
    else
      if s.ends_at-s.starts_at<>a.ends_at-a.starts_at then return false; end if;
      finish:=s.ends_at;
    end if;
    if public.calendar_interval_busy(s.starts_at,finish,a.id)
      or exists(select 1 from public.availability_slots where starts_at<finish and ends_at>s.starts_at and status<>'open')
      then return false; end if;
    update public.availability_slots set status='booked' where id=s.id;
    update public.appointments set slot_id=s.id,starts_at=s.starts_at,ends_at=finish,
      status=p_status,meeting_url=p_url,notes=p_notes,updated_at=now() where id=p_id;
  else
    if a.status<>'scheduled' and p_status='scheduled' then return false; end if;
    update public.appointments set status=p_status,meeting_url=p_url,notes=p_notes,updated_at=now() where id=p_id;
  end if;
  if ((p_slot is not null and p_slot<>a.slot_id) or p_status='cancelled') and a.starts_at>clock_timestamp() then
    select call_reservation_id into held from public.availability_slots where id=a.slot_id;
    if held is not null then
      perform public.release_call_reservation(held,'appointment changed');
    else
      update public.availability_slots set status='open' where id=a.slot_id and status='booked'
        and not public.calendar_interval_busy(a.starts_at,a.ends_at,a.id);
    end if;
  end if;
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(a.order_id,p_actor,'appointment',
    case when p_slot is not null then 'Consultation rescheduled'
         when p_status='cancelled' then 'Consultation cancelled' else 'Appointment updated' end,
    case when p_slot is not null then a.starts_at::text||' → '||s.starts_at::text else p_status end);
  return true;
end;
$$;

create or replace function public.project_meeting(p_order uuid,p_actor uuid,p_slot uuid,p_minutes int,p_url text,p_cancel uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare m public.project_meetings; s public.availability_slots; finish timestamptz; reserved int;
begin
  perform 1 from public.client_orders where id=p_order and payment_status='paid'
    and status in ('in_progress','client_review') and item_snapshot->>'kind'='service'
    and not coalesce((item_snapshot->>'booking_required')::boolean,false) for update;
  if not found then raise exception 'Inactive project'; end if;
  perform public.lock_call_calendar();
  perform public.expire_call_selections();
  if p_cancel is not null then
    update public.project_meetings set status='cancelled' where id=p_cancel and order_id=p_order
      and status='scheduled' and starts_at>now() returning * into m;
    if not found then raise exception 'Meeting unavailable'; end if;
    update public.availability_slots set status='open',project_meeting_id=null where project_meeting_id=m.id;
  else
    select * into s from public.availability_slots where id=p_slot and status='open' and starts_at>now();
    if not found or p_minutes not in (45,120) or s.ends_at-s.starts_at<>interval '45 minutes' then
      raise exception 'Invalid slot';
    end if;
    finish:=s.starts_at+make_interval(mins=>p_minutes);
    if public.calendar_interval_busy(s.starts_at,finish)
      or exists(select 1 from public.availability_slots where starts_at<finish and ends_at>s.starts_at and status<>'open')
      or (p_minutes=120 and not exists(select 1 from public.availability_slots where starts_at=s.starts_at+interval '1 hour'
        and ends_at=s.ends_at+interval '1 hour' and status='open')) then raise exception 'Slot unavailable'; end if;
    insert into public.project_meetings(order_id,starts_at,ends_at,meeting_url) values(p_order,s.starts_at,finish,p_url) returning * into m;
    update public.availability_slots set status='held',project_meeting_id=m.id where starts_at<finish and ends_at>s.starts_at and status='open';
    get diagnostics reserved=row_count;
    if reserved<(case when p_minutes=120 then 2 else 1 end) then raise exception 'Slot unavailable'; end if;
  end if;
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'project_meeting',
    case when p_cancel is null then 'Project meeting scheduled' else 'Project meeting cancelled' end,
    to_char(m.starts_at at time zone 'Asia/Dubai','DD Mon YYYY HH24:MI')||' – '||to_char(m.ends_at at time zone 'Asia/Dubai','HH24:MI')||' UAE');
  return m.id;
end;
$$;

revoke all on function public.lock_call_calendar(),public.is_hourly_call_start(timestamptz),
  public.calendar_interval_busy(timestamptz,timestamptz,uuid),public.release_call_reservation(uuid,text),
  public.expire_call_selections(),public.calendar_slots(timestamptz,timestamptz,integer),
  public.choose_call_slot(uuid,uuid,uuid),public.create_call_order_bundle(jsonb,jsonb,uuid[],uuid),
  public.attach_call_checkout(),public.release_expired_call_checkout(),public.confirm_paid_call(),
  public.publish_calendar_slots(uuid,jsonb),public.add_calendar_slot(uuid,timestamptz,timestamptz),
  public.set_calendar_slot(uuid,text) from public,anon,authenticated;
grant execute on function public.expire_call_selections(),public.calendar_slots(timestamptz,timestamptz,integer),
  public.choose_call_slot(uuid,uuid,uuid),public.create_call_order_bundle(jsonb,jsonb,uuid[],uuid),
  public.publish_calendar_slots(uuid,jsonb),public.add_calendar_slot(uuid,timestamptz,timestamptz),public.set_calendar_slot(uuid,text)
to service_role;

commit;
