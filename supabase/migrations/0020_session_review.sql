-- Private, categorical telemetry for explicitly started sessions. No browser URLs or titles.
begin;
create table public.work_sessions (
 id uuid primary key, order_id uuid not null references public.hourly_blocks(order_id),
 actor_id uuid not null references auth.users(id), source text not null check(source in ('browser','companion')),
 billable boolean not null, started_at timestamptz not null, last_seen timestamptz not null,
 ended_at timestamptz, end_reason text check(end_reason in ('end','expired','cap','revoked','closed','switched')),
 confirmed_until timestamptz, review_claimed_at timestamptz, reviewed_at timestamptz, assessment text check(assessment in ('clear','possible_research','signal_loss','unclear')),
 check(last_seen>=started_at and (ended_at is null or ended_at>=started_at))
);
create index work_session_recent on public.work_sessions(actor_id,last_seen desc);
create index work_session_review on public.work_sessions(ended_at) where reviewed_at is null;
create table public.work_periods (
 id uuid primary key default gen_random_uuid(), session_id uuid not null references public.work_sessions(id) on delete cascade,
 reason text not null check(reason in ('design','research','portal','idle','outside','social','unverified','unavailable','manual')),
 started_at timestamptz not null,ended_at timestamptz not null,final boolean not null default false,
 decision text not null check(decision in ('tracked','excluded','pending','accepted','dismissed')),
 resolved_at timestamptz, resolved_by uuid references auth.users(id), check(ended_at>=started_at)
);
create unique index one_live_period on public.work_periods(session_id) where not final;
create index work_period_by_session on public.work_periods(session_id,started_at);
alter table public.work_sessions enable row level security;
alter table public.work_periods enable row level security;
revoke all on public.work_sessions,public.work_periods from public,anon,authenticated;
grant select,insert,update,delete on public.work_sessions,public.work_periods to service_role;

-- Resolve uncertainty privately. Short transitions never enter the billing ledger.
create function public.finish_work_period(p_period uuid,p_end timestamptz) returns void
language sql security definer set search_path='' as $$
 update public.work_periods set ended_at=greatest(started_at,p_end),final=true,
 decision=case when reason in ('unverified','unavailable') and p_end-started_at>=interval '30 seconds' then 'pending' else decision end
 where id=p_period and not final;
$$;
create function public.finish_work_session(p_session uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.work_sessions;
begin
 select * into s from public.work_sessions where id=p_session for update;
 if s.id is null or s.ended_at is not null then return;end if;
 perform public.finish_work_period(id,s.last_seen) from public.work_periods where session_id=p_session and not final;
 update public.work_sessions set ended_at=s.last_seen,end_reason=p_reason where id=p_session;
 if not exists(select 1 from public.work_periods where session_id=p_session and decision='pending') then
   update public.work_sessions set assessment='clear',reviewed_at=clock_timestamp() where id=p_session;
 end if;
end $$;
create or replace function public.hourly_flush(p_order uuid) returns void language plpgsql security definer set search_path='' as $$
declare b public.hourly_blocks;t public.hourly_timers;o public.client_orders;elapsed integer;credited integer;until_at timestamptz;begin
 select * into o from public.client_orders where id=p_order for update;
 select * into b from public.hourly_blocks where order_id=p_order for update;
 select * into t from public.hourly_timers where order_id=p_order for update;
 if t.order_id is null or t.state<>'running' then return;end if;
 if o.payment_status<>'paid' or o.status not in ('in_progress','client_review') or b.state<>'authorized' then
  update public.hourly_timers set state='paused' where order_id=p_order;return;
 end if;
 -- Only the latest confirmed signal can extend a metered session. The remaining
 -- lease is an estimate and cannot be posted by the sweeper or another staff action.
 until_at=least(clock_timestamp(),t.lease_until);
 select least(until_at,coalesce(ws.confirmed_until,t.accounted_at)) into until_at
   from public.work_sessions ws where ws.order_id=t.order_id and ws.actor_id=t.actor_id
     and ws.source=t.source and ws.ended_at is null;
 if not found then until_at=least(clock_timestamp(),t.lease_until);end if;
 elapsed=greatest(0,floor(extract(epoch from until_at-t.accounted_at))::integer);
 credited=case when t.billable then least(elapsed,greatest(0,b.authorized_minutes*60-b.used_seconds)) else elapsed end;
 if credited>0 then
  insert into public.hourly_time_entries(order_id,actor_id,request_key,kind,seconds,billable,started_at,ended_at,note,source)
  values(p_order,t.actor_id,gen_random_uuid(),'timer',credited,t.billable,t.accounted_at,t.accounted_at+make_interval(secs=>credited),t.note,t.source||':'||t.category);
  update public.hourly_blocks set used_seconds=used_seconds+case when t.billable then credited else 0 end,
   nonbillable_seconds=nonbillable_seconds+case when not t.billable then credited else 0 end where order_id=p_order;
 end if;
 update public.hourly_timers set accounted_at=greatest(accounted_at,until_at),state=case when clock_timestamp()>=lease_until or (t.billable and b.used_seconds+credited>=b.authorized_minutes*60) then 'paused' else state end where order_id=p_order;
end $$;

-- Every duration comes from the database clock. Device evidence can only shorten a charge.
create function public.work_tick(p_order uuid,p_actor uuid,p_request uuid,p_session uuid,p_reason text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 s public.work_sessions; w public.work_periods; t public.hourly_timers; b public.hourly_blocks;
 stamp timestamptz; cutoff timestamptz; carry_from timestamptz; src text:=p_data->>'source'; other_session uuid; is_work boolean;
 idle integer:=least(90,greatest(0,coalesce((p_data->>'idle_seconds')::integer,0)));
begin
 if not exists(select 1 from public.staff_members where user_id=p_actor and active and role in ('owner','admin','engineer'))
    then raise exception 'Engineering staff required';end if;
 if src is null or src not in ('browser','companion') or p_reason is null or p_reason not in
  ('design','research','portal','idle','outside','social','unverified','unavailable','manual','end')
  or (src='browser' and p_reason not in ('portal','idle','outside','end','manual'))
  or (src='companion' and p_reason='portal') then raise exception 'Invalid activity signal';end if;
 perform pg_advisory_xact_lock(hashtextextended('hourly-actor:'||p_actor::text,0));
 perform 1 from public.client_orders where id=p_order for update;
 select * into b from public.hourly_blocks where order_id=p_order for update;
 if b.order_id is null then raise exception 'Hourly order unavailable';end if;
 if exists(select 1 from public.hourly_commands where request_key=p_request and order_id=p_order and actor_id=p_actor) then return;end if;
 select * into s from public.work_sessions where id=p_session for update;
 if s.id is not null and (s.order_id<>p_order or s.actor_id<>p_actor or s.source<>src) then raise exception 'Session mismatch';end if;
 if s.ended_at is not null then
   if p_reason='end' then return;end if;
   raise exception 'Session has ended. Start again.';
 end if;
 stamp=clock_timestamp();
 is_work=p_reason in ('design','portal','research');
 if s.id is null then
   if p_reason='end' then
     insert into public.work_sessions(id,order_id,actor_id,source,billable,started_at,last_seen,ended_at,end_reason,assessment,reviewed_at)
     values(p_session,p_order,p_actor,src,false,stamp,stamp,stamp,'end','clear',stamp);return;
   end if;
   if b.state<>'authorized' or not exists(select 1 from public.client_orders where id=p_order and payment_status='paid' and status in ('in_progress','client_review')) then raise exception 'Active paid block required';end if;
   for other_session in select id from public.work_sessions where order_id=p_order and ended_at is null for update loop
     if exists(select 1 from public.work_sessions where id=other_session and last_seen>stamp-interval '90 seconds')
       then raise exception 'End the active tracking session first'; end if;
     perform public.hourly_flush(p_order);
     perform public.finish_work_session(other_session,'expired');
   end loop;
   insert into public.work_sessions(id,order_id,actor_id,source,billable,started_at,last_seen)
   values(p_session,p_order,p_actor,src,coalesce((p_data->>'billable')::boolean,true),stamp,stamp) returning * into s;
 end if;
 if is_work and s.billable is distinct from (p_data->>'billable')::boolean then raise exception 'Restart to change billing';end if;
 select * into t from public.hourly_timers where order_id=p_order for update;
 if t.state='running' and t.lease_until>stamp and (t.actor_id<>p_actor or t.source<>src) then raise exception 'Another timer is running';end if;
 select * into w from public.work_periods where session_id=p_session and not final for update;
 -- Hold the inactive tail provisionally. If input resumes before the idle
 -- threshold the next signal confirms it. An idle transition trims the whole tail.
 if stamp-s.last_seen>interval '90 seconds' then
   perform public.hourly_flush(p_order);
   perform public.finish_work_period(w.id,s.last_seen);
   w.id=null;
 elsif w.reason in ('portal','design','research') and t.state='running' and t.actor_id=p_actor and t.source=src then
   cutoff=greatest(t.accounted_at,stamp-make_interval(secs=>idle));
   update public.work_sessions set confirmed_until=cutoff where id=p_session;
   if p_reason=w.reason then
     carry_from=cutoff;
   elsif p_reason='idle' then
     perform public.finish_work_period(w.id,cutoff);
     insert into public.work_periods(session_id,started_at,ended_at,reason,decision)
       values(p_session,cutoff,stamp,'idle','excluded') returning * into w;
   end if;
 end if;
 perform public.hourly_action(p_order,p_actor,p_request,case when is_work then 'start' else 'pause' end,
   p_data||jsonb_build_object('category',case when p_reason='research' then 'research' else 'design' end));
 -- hourly_action renews the lease at now(). Preserve the start of the pending
 -- interval so that a later heartbeat can confirm it without rounding it twice.
 if carry_from is not null then
   update public.hourly_timers set accounted_at=carry_from where order_id=p_order and state='running';
 end if;
 if w.id is not null and w.reason<>p_reason then perform public.finish_work_period(w.id,stamp);w.id=null;end if;
 if p_reason<>'end' then
   if w.id is null then
     insert into public.work_periods(session_id,reason,started_at,ended_at,decision)
     values(p_session,p_reason,stamp,stamp,case when is_work then 'tracked' else 'excluded' end);
   else update public.work_periods set ended_at=stamp where id=w.id;end if;
 end if;
 update public.work_sessions set last_seen=stamp where id=p_session;
 if p_reason='end' then perform public.finish_work_session(p_session,'end');
 elsif s.billable and exists(select 1 from public.hourly_blocks where order_id=p_order and used_seconds>=authorized_minutes*60) then
   perform public.finish_work_session(p_session,'cap');
 end if;
end $$;
create function public.work_resolve(p_actor uuid,p_order uuid,p_period uuid,p_accept boolean,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare w public.work_periods; s public.work_sessions; secs integer;
begin
 if not exists(select 1 from public.staff_members where user_id=p_actor and active and role in ('owner','admin','engineer'))
   then raise exception 'Engineering staff required';end if;
 perform pg_advisory_xact_lock(hashtextextended('hourly-actor:'||p_actor::text,0));
 perform 1 from public.client_orders where id=p_order for update;
 select * into w from public.work_periods where id=p_period for update;
 select * into s from public.work_sessions where id=w.session_id;
 if s.id is null or s.order_id<>p_order or s.actor_id<>p_actor or not w.final or w.reason not in ('unverified','unavailable')
    then raise exception 'Review period unavailable';end if;
 if w.decision in ('accepted','dismissed') then
   if (w.decision='accepted')=p_accept then return;end if;raise exception 'Already reviewed';
 end if;
 if w.decision<>'pending' or p_accept is null then raise exception 'Review period unavailable';end if;
 if p_accept then
   if coalesce(length(btrim(p_note)),0) not between 3 and 950 then raise exception 'Describe the actual work';end if;
   secs=floor(extract(epoch from w.ended_at-w.started_at))::integer;
   perform public.hourly_action(p_order,p_actor,gen_random_uuid(),'manual',
    jsonb_build_object('seconds',secs,'started_at',w.started_at,'billable',s.billable,'note',btrim(p_note)));
 end if;
 update public.work_periods set decision=case when p_accept then 'accepted' else 'dismissed' end,
   resolved_by=p_actor,resolved_at=clock_timestamp() where id=p_period;
end $$;
create function public.work_sweep() returns void language plpgsql security definer set search_path='' as $$
declare s public.work_sessions;
begin
 for s in select * from public.work_sessions where ended_at is null and last_seen<clock_timestamp()-interval '90 seconds'
    order by last_seen limit 100 loop
   -- Acquire locks in the same order as work_tick. Recheck liveness under lock.
   perform 1 from public.client_orders where id=s.order_id for update skip locked;
   if not found then continue;end if;
   perform 1 from public.work_sessions where id=s.id and ended_at is null
     and last_seen<clock_timestamp()-interval '90 seconds' for update;
   if not found then continue;end if;
   update public.hourly_timers set state='paused' where order_id=s.order_id and actor_id=s.actor_id and source=s.source;
   perform public.finish_work_session(s.id,'expired');
 end loop;
 -- Keep audit entries. Only the private activity breakdown has a short retention period.
 delete from public.work_sessions ws where ws.ended_at<now()-interval '30 days'
   and not exists(select 1 from public.work_periods wp where wp.session_id=ws.id and wp.decision='pending');
end $$;
-- Release the session on explicit revocation or reconciliation. A closed
-- block can no longer accept hours, so it must never solicit new billable time.
create function public.end_work_tracking() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='hourly_blocks' then
   perform public.finish_work_session(id,'closed') from public.work_sessions where order_id=new.order_id and ended_at is null;
   update public.work_periods p set decision='dismissed',resolved_at=clock_timestamp() from public.work_sessions s
    where p.session_id=s.id and s.order_id=new.order_id and p.decision='pending';
 else
   perform public.finish_work_session(id,'revoked') from public.work_sessions
    where order_id=new.order_id and actor_id=new.actor_id and source='companion' and ended_at is null;
   update public.hourly_timers set state='paused' where order_id=new.order_id and actor_id=new.actor_id and source='companion';
 end if;
 return new;
end $$;
revoke all on function public.end_work_tracking() from public,anon,authenticated;
create trigger work_block_closed after update of state on public.hourly_blocks for each row
 when (new.state='closed' and old.state is distinct from new.state) execute function public.end_work_tracking();
create trigger work_token_revoked after update of revoked_at on public.hourly_companion_tokens for each row
 when (new.revoked_at is not null and old.revoked_at is null) execute function public.end_work_tracking();
revoke all on function public.finish_work_period(uuid,timestamptz),public.finish_work_session(uuid,text),public.work_tick(uuid,uuid,uuid,uuid,text,jsonb),public.work_resolve(uuid,uuid,uuid,boolean,text),public.work_sweep() from public,anon,authenticated;
grant execute on function public.work_tick(uuid,uuid,uuid,uuid,text,jsonb),public.work_resolve(uuid,uuid,uuid,boolean,text),public.work_sweep() to service_role;
commit;
