-- Cancel or move a consultation while preserving its order and calendar identity.
create function public.change_consultation(
  p_id uuid, p_actor uuid, p_status text, p_slot uuid, p_url text, p_notes text
) returns boolean language plpgsql security definer set search_path='' as $$
declare a public.appointments; s public.availability_slots; paid text;
begin
  select payment_status into paid from public.client_orders
  where id=(select order_id from public.appointments where id=p_id) for update;
  select * into a from public.appointments where id=p_id for update;
  if not found then return false; end if;

  if p_slot is not null then
    if paid <> 'paid' or a.status not in ('scheduled','cancelled') or p_status <> 'scheduled' then
      return false;
    end if;
    select * into s from public.availability_slots where id=p_slot for update;
    if not found or s.status <> 'open' or s.starts_at <= now() then return false; end if;
    update public.availability_slots set status='booked' where id=s.id;
    update public.appointments set slot_id=s.id, starts_at=s.starts_at, ends_at=s.ends_at,
      status=p_status, meeting_url=p_url, notes=p_notes, updated_at=now() where id=p_id;
    update public.availability_slots set status='open'
      where id=a.slot_id and status='booked' and starts_at>now();
  else
    if a.status <> 'scheduled' and p_status='scheduled' then return false; end if;
    update public.appointments set status=p_status, meeting_url=p_url, notes=p_notes,
      updated_at=now() where id=p_id;
  end if;
  insert into public.order_events(order_id,actor_id,kind,title,detail)
  values(a.order_id,p_actor,'appointment',
    case when p_slot is not null then 'Consultation rescheduled'
         when p_status='cancelled' then 'Consultation cancelled'
         else 'Appointment updated' end,
    case when p_slot is not null then a.starts_at::text || ' → ' || s.starts_at::text
         else p_status end);
  return true;
end $$;
revoke all on function public.change_consultation(uuid,uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.change_consultation(uuid,uuid,text,uuid,text,text) to service_role;
