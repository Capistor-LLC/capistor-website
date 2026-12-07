begin;
create table public.project_meetings (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.client_orders(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null check(ends_at > starts_at),
  meeting_url text not null,
  status text not null default 'scheduled' check(status in ('scheduled','cancelled')),
  created_at timestamptz not null default now()
);
alter table public.project_meetings enable row level security;
revoke all on public.project_meetings from public, anon, authenticated;
grant select,insert,update on public.project_meetings to service_role;
create index project_meetings_by_order on public.project_meetings(order_id, starts_at);
alter table public.availability_slots add column project_meeting_id uuid references public.project_meetings(id);

create function public.project_meeting(p_order uuid,p_actor uuid,p_slot uuid,p_minutes int,p_url text,p_cancel uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare m public.project_meetings; s public.availability_slots; finish timestamptz; reserved int;
begin
  perform 1 from public.client_orders where id=p_order and payment_status='paid'
    and status in ('in_progress','client_review') and item_snapshot->>'kind'='service'
    and not coalesce((item_snapshot->>'booking_required')::boolean,false) for update;
  if not found then raise exception 'Inactive project'; end if;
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
    finish=s.starts_at+make_interval(mins=>p_minutes);
    perform 1 from public.availability_slots where starts_at<finish and ends_at>s.starts_at order by starts_at,id for update;
    if exists(select 1 from public.availability_slots where starts_at<finish and ends_at>s.starts_at and status<>'open')
      or (p_minutes=120 and not exists(select 1 from public.availability_slots where starts_at=s.starts_at+interval '1 hour'
        and ends_at=s.ends_at+interval '1 hour' and status='open')) then raise exception 'Slot unavailable'; end if;
    insert into public.project_meetings(order_id,starts_at,ends_at,meeting_url) values(p_order,s.starts_at,finish,p_url) returning * into m;
    update public.availability_slots set status='held',project_meeting_id=m.id where starts_at<finish and ends_at>s.starts_at and status='open';
    get diagnostics reserved = row_count;
    if reserved < (case when p_minutes=120 then 2 else 1 end) then raise exception 'Slot unavailable'; end if;
  end if;
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'project_meeting',
    case when p_cancel is null then 'Project meeting scheduled' else 'Project meeting cancelled' end,
    to_char(m.starts_at at time zone 'Asia/Dubai','DD Mon YYYY HH24:MI')||' – '||to_char(m.ends_at at time zone 'Asia/Dubai','HH24:MI')||' UAE');
  return m.id;
end $$;
revoke all on function public.project_meeting(uuid,uuid,uuid,int,text,uuid) from public,anon,authenticated;
grant execute on function public.project_meeting(uuid,uuid,uuid,int,text,uuid) to service_role;
commit;
