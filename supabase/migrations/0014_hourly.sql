-- New prepaid engineering blocks only. Existing orders are not enrolled.
begin;
insert into public.shop_items(slug,title,kind,category,summary,description,price_minor,currency,scope,exclusions,delivery_days,revision_limit,published,checkout_enabled,requires_quote,agreement_required,booking_required)
values('hourly-engineering','Hourly engineering','service','Engineering time','Engineering support at an agreed hourly rate, with a prepaid time cap.',
 'Start with a scope and a minimum/maximum time estimate. Choose the hours you authorize before payment. Only recorded active work or explicitly entered work consumes the block. The timer stops at the authorized limit. Unused time stays visible for reconciliation under the agreed terms.',
 6000,'USD','Engineering scope, estimated range and authorized time are agreed before payment.',
 'Components, manufacturing, external costs, certification and additional time require separate approval.',3,1,true,false,true,true,false);

create table public.hourly_blocks (
 order_id uuid primary key references public.client_orders(id),
 revision uuid not null default gen_random_uuid(),
 state text not null default 'estimating' check(state in ('estimating','awaiting_authorization','authorized','closed')),
 rate_minor integer not null default 6000 check(rate_minor between 100 and 1000000),
 estimate_min_minutes integer check(estimate_min_minutes between 15 and 4800 and estimate_min_minutes%15=0),
 estimate_max_minutes integer check(estimate_max_minutes between 15 and 4800 and estimate_max_minutes%15=0),
 authorized_minutes integer check(authorized_minutes between 15 and 4800 and authorized_minutes%15=0),
 authorized_total_minor integer,
 funded_total_minor integer,discount_minor integer not null default 0 check(discount_minor>=0),
 authorization_revision uuid,authorized_at timestamptz, authorized_by uuid references auth.users(id),
 used_seconds integer not null default 0 check(used_seconds>=0),
 nonbillable_seconds integer not null default 0 check(nonbillable_seconds>=0),
 scope text not null default '',exclusions text not null default '',
 findings text not null default '', file_ids uuid[] not null default '{}',
 closed_at timestamptz,reconciliation_note text not null default '',created_at timestamptz not null default now(),
 check(estimate_max_minutes>=estimate_min_minutes),
 check(authorized_minutes is null or (authorized_minutes between estimate_min_minutes and estimate_max_minutes and used_seconds<=authorized_minutes*60))
);
create table public.hourly_timers (
 order_id uuid primary key references public.hourly_blocks(order_id),
 actor_id uuid not null references auth.users(id),
 state text not null check(state in ('running','paused')),
 source text not null check(source in ('browser','companion')),
 category text not null check(category in ('design','research')),
 billable boolean not null, note text not null,
 accounted_at timestamptz not null,lease_until timestamptz not null
);
create table public.hourly_time_entries (
 id uuid primary key default gen_random_uuid(),order_id uuid not null references public.hourly_blocks(order_id),
 actor_id uuid not null references auth.users(id),request_key uuid not null,
 kind text not null check(kind in ('timer','manual','credit')),
 seconds integer not null check(seconds<>0),billable boolean not null,
 started_at timestamptz not null,ended_at timestamptz not null,
 note text not null, source text not null,
 reverses_id uuid unique references public.hourly_time_entries(id),created_at timestamptz not null default now(),
 unique(order_id,request_key),check(ended_at>=started_at),check((kind='credit' and seconds<0 and reverses_id is not null) or (kind<>'credit' and seconds>0 and reverses_id is null))
);
create index hourly_time_order on public.hourly_time_entries(order_id,created_at,id);
create table public.hourly_thresholds (
 order_id uuid not null references public.hourly_blocks(order_id),threshold integer not null check(threshold in (50,80,90,100)),
 notification_id uuid not null unique references public.notification_outbox(id),created_at timestamptz not null default now(),primary key(order_id,threshold)
);
create table public.hourly_commands (
 request_key uuid primary key,order_id uuid not null references public.hourly_blocks(order_id),actor_id uuid not null references auth.users(id),action text not null,created_at timestamptz not null default now()
);
create table public.hourly_companion_tokens (
 token_hash text primary key,order_id uuid not null references public.hourly_blocks(order_id),
 actor_id uuid not null references auth.users(id),expires_at timestamptz not null,revoked_at timestamptz,
 created_at timestamptz not null default now()
);
do $$ declare t text;begin
 foreach t in array array['hourly_blocks','hourly_timers','hourly_time_entries','hourly_thresholds','hourly_commands','hourly_companion_tokens'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
create trigger hourly_entries_immutable before update or delete on public.hourly_time_entries for each row execute function public.immutable_record();
create trigger hourly_commands_immutable before update or delete on public.hourly_commands for each row execute function public.immutable_record();
create trigger hourly_thresholds_immutable before update or delete on public.hourly_thresholds for each row execute function public.immutable_record();

create function public.initialize_hourly_order() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.item_snapshot->>'slug'='hourly-engineering' and new.item_snapshot->>'hourly_policy_version'='1' then
  insert into public.hourly_blocks(order_id,scope,exclusions) values(new.id,coalesce(new.item_snapshot->>'scope',''),coalesce(new.item_snapshot->>'exclusions',''));
 end if;return new;
end $$;
create trigger initialize_hourly after insert on public.client_orders for each row execute function public.initialize_hourly_order();

create function public.hourly_estimate(p_order uuid,p_actor uuid,p_revision uuid,p_min integer,p_max integer,p_rate integer,p_scope text,p_exclusions text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.client_orders;b public.hourly_blocks;begin
 if not exists(select 1 from public.staff_members where user_id=p_actor and active and role in ('owner','admin','engineer')) then raise exception 'Engineering staff required';end if;
 select * into o from public.client_orders where id=p_order for update;
 select * into b from public.hourly_blocks where order_id=p_order for update;
 if b.order_id is null or b.revision is distinct from p_revision then raise exception 'Hourly estimate changed';end if;
 if o.payment_status<>'unpaid' or o.status in ('cancelled','completed') or exists(select 1 from public.payment_attempts where order_id=p_order)
  or exists(select 1 from public.document_signatures s join public.order_documents d on d.id=s.document_id where d.order_id=p_order and d.kind='contract') then raise exception 'Signed or payment-started scope is locked';end if;
 if p_min is null or p_max is null or p_min<15 or p_max>4800 or p_min>p_max or p_min%15<>0 or p_max%15<>0 or p_rate is null or p_rate not between 100 and 1000000
  or coalesce(length(btrim(p_scope)),0) not between 1 and 10000 or coalesce(length(btrim(p_exclusions)),0) not between 1 and 10000 then raise exception 'Invalid hourly estimate';end if;
 update public.hourly_blocks set scope=p_scope,exclusions=p_exclusions,estimate_min_minutes=p_min,estimate_max_minutes=p_max,rate_minor=p_rate,authorized_minutes=null,authorized_total_minor=null,authorized_by=null,authorization_revision=null,authorized_at=null,state='awaiting_authorization',revision=gen_random_uuid() where order_id=p_order;
 update public.client_orders set item_snapshot=item_snapshot||jsonb_build_object('scope',p_scope,'exclusions',p_exclusions,'requires_quote',true,'hourly_rate_minor',p_rate),status='scoping',updated_at=now() where id=p_order;
 update public.order_documents set status='superseded' where order_id=p_order and kind='contract';
 insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'hourly_estimate','Engineering time estimate prepared',
  p_min||'–'||p_max||' minutes at '||round(p_rate::numeric/100,2)||' USD per hour. The client chooses the authorized block before payment.');
end $$;

create function public.hourly_authorize(p_order uuid,p_client uuid,p_revision uuid,p_minutes integer,p_title text,p_contract text,p_hash text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.client_orders;b public.hourly_blocks;amount integer;v integer;begin
 select * into o from public.client_orders where id=p_order and client_id=p_client for update;
 select * into b from public.hourly_blocks where order_id=p_order for update;
 if o.id is not null and b.state='authorized' and b.authorization_revision=p_revision and b.authorized_by=p_client and b.authorized_minutes=p_minutes then return;end if;
 if o.id is null or b.order_id is null or b.revision is distinct from p_revision or b.state<>'awaiting_authorization' then raise exception 'Hourly estimate changed';end if;
 if o.payment_status<>'unpaid' or exists(select 1 from public.payment_attempts where order_id=p_order) or o.status in ('cancelled','completed') then raise exception 'Hourly authorization is locked';end if;
 if p_minutes is null or p_minutes not between b.estimate_min_minutes and b.estimate_max_minutes or p_minutes%15<>0 then raise exception 'Choose hours within the agreed estimate';end if;
 if coalesce(length(p_contract),0)=0 or coalesce(length(p_hash),0)<>64 then raise exception 'Reviewed contract template required';end if;
 amount=round(p_minutes::numeric*b.rate_minor/60)::integer;
 update public.hourly_blocks set authorized_minutes=p_minutes,authorized_total_minor=amount,authorization_revision=p_revision,authorized_at=now(),authorized_by=p_client,state='authorized',revision=gen_random_uuid() where order_id=p_order;
 update public.client_orders set total_minor=amount,item_snapshot=item_snapshot||jsonb_build_object('price_minor',amount,'requires_quote',false,'tax_bps',0,'tax_mode','none','hourly_authorized_minutes',p_minutes,'hourly_rate_minor',b.rate_minor),status='awaiting_agreement',updated_at=now() where id=p_order;
 update public.order_documents set status='superseded' where order_id=p_order and kind='contract';
 select coalesce(max(version),0)+1 into v from public.order_documents where order_id=p_order and kind='contract';
 insert into public.order_documents(order_id,kind,version,title,body,sha256,status) values(p_order,'contract',v,p_title,p_contract,p_hash,'draft');
 insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_client,'hourly_authorization','Engineering hours authorized',p_minutes||' minutes authorized. Maximum prepaid amount '||round(amount::numeric/100,2)||' USD. Additional time requires a separately authorized order.');
end $$;

-- All metering happens under the order/block locks. No client-supplied elapsed time.
create function public.hourly_flush(p_order uuid) returns void language plpgsql security definer set search_path='' as $$
declare b public.hourly_blocks;t public.hourly_timers;o public.client_orders;elapsed integer;credited integer;until_at timestamptz;begin
 select * into o from public.client_orders where id=p_order for update;
 select * into b from public.hourly_blocks where order_id=p_order for update;
 select * into t from public.hourly_timers where order_id=p_order for update;
 if t.order_id is null or t.state<>'running' then return;end if;
 if o.payment_status<>'paid' or o.status not in ('in_progress','client_review') or b.state<>'authorized' then
  update public.hourly_timers set state='paused' where order_id=p_order;return;
 end if;
 until_at=least(clock_timestamp(),t.lease_until);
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

create function public.hourly_queue_thresholds(p_order uuid) returns void language plpgsql security definer set search_path='' as $$
declare o public.client_orders;b public.hourly_blocks;n integer;notice uuid;approved jsonb;body text;unused integer;begin
 select * into o from public.client_orders where id=p_order for update;
 select * into b from public.hourly_blocks where order_id=p_order for update;
 if b.authorized_at is null or o.payment_status<>'paid' or o.item_snapshot->>'hourly_policy_version'<>'1' then return;end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'filename',filename,'sha256',sha256,'version_label',version_label) order by filename,id),'[]') into approved
 from public.project_files where order_id=p_order and status='approved' and uploaded_by<>o.client_id and id=any(b.file_ids);
 unused=greatest(0,coalesce(b.funded_total_minor,b.authorized_total_minor)-round(b.used_seconds::numeric*coalesce(b.funded_total_minor,b.authorized_total_minor)/(b.authorized_minutes*60))::integer);
 foreach n in array array[50,80,90,100] loop
  if b.used_seconds::bigint*100>=b.authorized_minutes::bigint*60*n and not exists(select 1 from public.hourly_thresholds where order_id=p_order and threshold=n) then
   notice=gen_random_uuid();
   body='Engineering time update for '||o.reference||'. '||n||'% of the authorized time threshold has been reached. Recorded billable time: '||round(b.used_seconds::numeric/3600,2)||' hours of '||round(b.authorized_minutes::numeric/60,2)||'. Findings: '||coalesce(nullif(b.findings,''),'No findings have been recorded yet.')||E'\n\nSign in to review the time ledger and approved files: /portal/orders/'||p_order::text||'?tab=hours';
   insert into public.notification_outbox(id,order_id,recipient_user_id,channel,template_key,payload)
   values(notice,p_order,o.client_id,'email','hourly_usage_summary',jsonb_build_object('hourly_version',1,'delivery_hold',false,'threshold',n,'authorized_seconds',b.authorized_minutes*60,'used_seconds',b.used_seconds,'rate_minor',b.rate_minor,'maximum_minor',b.authorized_total_minor,'funded_minor',coalesce(b.funded_total_minor,b.authorized_total_minor),'discount_minor',b.discount_minor,'unused_minor',unused,'findings',b.findings,'approved_files',approved,'path','/portal/orders/'||p_order::text||'?tab=hours','subject',o.reference||' · Engineering time update · '||n||'%','text',body));
   insert into public.hourly_thresholds(order_id,threshold,notification_id) values(p_order,n,notice);
   insert into public.order_events(order_id,kind,title,detail) values(p_order,'hourly_threshold','Engineering time update · '||n||'%',body);
  end if;
 end loop;
end $$;

create function public.hourly_action(p_order uuid,p_actor uuid,p_request uuid,p_action text,p_data jsonb default '{}')
returns void language plpgsql security definer set search_path='' as $$
declare o public.client_orders;b public.hourly_blocks;t public.hourly_timers;e public.hourly_time_entries;
 secs integer;started timestamptz;ended timestamptz;lease_deadline timestamptz;bill boolean;record_start boolean:=false;note text;work_source text;work_category text;
begin
 if not exists(select 1 from public.staff_members where user_id=p_actor and active and role in ('owner','admin','engineer')) then raise exception 'Engineering staff required';end if;
 perform pg_advisory_xact_lock(hashtextextended('hourly-actor:'||p_actor::text,0));
 select * into o from public.client_orders where id=p_order for update;
 select * into b from public.hourly_blocks where order_id=p_order for update;
 if b.order_id is null then raise exception 'Hourly order unavailable';end if;
 if exists(select 1 from public.hourly_commands where request_key=p_request and order_id=p_order and actor_id=p_actor and action=p_action) then return;end if;
 insert into public.hourly_commands(request_key,order_id,actor_id,action) values(p_request,p_order,p_actor,p_action);
 if p_data->>'source'='companion' and not exists(select 1 from public.hourly_companion_tokens where token_hash=p_data->>'token_hash' and order_id=p_order and actor_id=p_actor and revoked_at is null and expires_at>clock_timestamp()) then raise exception 'Companion pairing expired or revoked';end if;
 perform public.hourly_flush(p_order);
 select * into b from public.hourly_blocks where order_id=p_order;
 select * into t from public.hourly_timers where order_id=p_order;
 if p_action='pause' then
  if t.actor_id<>p_actor and not exists(select 1 from public.staff_members where user_id=p_actor and role in ('owner','admin')) then raise exception 'Only the timer owner may pause it';end if;
  update public.hourly_timers set state='paused' where order_id=p_order and (p_data->>'source' is distinct from 'companion' or hourly_timers.source='companion');
  perform public.hourly_queue_thresholds(p_order);return;
 end if;
 if p_action='revoke_companion' then
  update public.hourly_companion_tokens set revoked_at=now() where order_id=p_order and actor_id=p_actor and revoked_at is null;
  update public.hourly_timers set state='paused' where order_id=p_order and actor_id=p_actor and source='companion';
  perform public.hourly_queue_thresholds(p_order);return;
 end if;
 if p_action in ('credit','close') then
  if b.authorized_at is null or o.payment_status not in ('paid','partially_refunded','refunded','disputed') then raise exception 'A settled authorized block is required for reconciliation';end if;
 elsif o.payment_status<>'paid' or o.status not in ('in_progress','client_review') or b.state<>'authorized' then raise exception 'Paid active authorized hourly block required';end if;
 if p_action='update' then
  if coalesce(length(p_data->>'findings'),0)>4000 then raise exception 'Findings too long';end if;
  if (select count(*) from public.project_files where order_id=p_order and status='approved' and uploaded_by<>o.client_id and id in(select jsonb_array_elements_text(p_data->'files')::uuid))<>jsonb_array_length(p_data->'files') then raise exception 'Choose approved deliverables from this order';end if;
  update public.hourly_blocks set findings=p_data->>'findings',file_ids=array(select jsonb_array_elements_text(p_data->'files')::uuid) where order_id=p_order;
 elsif p_action in ('start','heartbeat') then
  work_source=coalesce(p_data->>'source','browser');work_category=coalesce(p_data->>'category','design');
  bill=coalesce((p_data->>'billable')::boolean,true);note=btrim(coalesce(p_data->>'note',''));
  if work_source not in ('browser','companion') or work_category not in ('design','research') or length(note) not between 1 and 1000 then raise exception 'Describe the scoped work before tracking';end if;
  if bill and b.used_seconds>=b.authorized_minutes*60 then
   update public.hourly_timers set state='paused' where order_id=p_order;
   perform public.hourly_queue_thresholds(p_order);return;
  end if;
  if t.state='running' and t.actor_id<>p_actor and t.lease_until>clock_timestamp() then raise exception 'Another engineer is tracking this order';end if;
  if exists(select 1 from public.hourly_timers where actor_id=p_actor and order_id<>p_order and state='running' and lease_until>clock_timestamp()) then raise exception 'Pause your other project timer first';end if;
  if p_action='heartbeat' and (t.order_id is null or t.actor_id<>p_actor or t.source<>work_source or t.state<>'running') then raise exception 'Start the timer before sending activity';end if;
  record_start=t.order_id is null or t.state is distinct from 'running' or t.actor_id is distinct from p_actor or t.source is distinct from work_source or t.category is distinct from work_category or t.billable is distinct from bill or t.note is distinct from note;
  lease_deadline=clock_timestamp()+interval '90 seconds';
  if work_source='companion' then select least(lease_deadline,expires_at) into lease_deadline from public.hourly_companion_tokens where token_hash=p_data->>'token_hash';end if;
  insert into public.hourly_timers(order_id,actor_id,state,source,category,billable,note,accounted_at,lease_until)
  values(p_order,p_actor,'running',work_source,work_category,bill,note,clock_timestamp(),lease_deadline)
  on conflict(order_id) do update set actor_id=excluded.actor_id,state='running',source=excluded.source,category=excluded.category,billable=excluded.billable,note=excluded.note,accounted_at=excluded.accounted_at,lease_until=excluded.lease_until;
 elsif p_action='manual' then
  secs=(p_data->>'seconds')::integer;started=(p_data->>'started_at')::timestamptz;ended=started+make_interval(secs=>secs);
  bill=(p_data->>'billable')::boolean;note=btrim(coalesce(p_data->>'note',''));
  if secs is null or secs not between 1 and 28800 or bill is null or started is null or started<coalesce((select min(created_at) from public.payment_events where order_id=p_order and event_type='accepted'),b.authorized_at) or ended>clock_timestamp()+interval '1 second' or length(note) not between 1 and 1000 then raise exception 'Enter a valid completed work interval';end if;
  if t.state='running' or exists(select 1 from public.hourly_timers where actor_id=p_actor and state='running' and lease_until>clock_timestamp()) then raise exception 'Pause the running timer before entering time';end if;
  if bill and b.used_seconds+secs>b.authorized_minutes*60 then raise exception 'Manual entry exceeds authorized time';end if;
  if exists(select 1 from public.hourly_time_entries where (order_id=p_order or actor_id=p_actor) and kind<>'credit' and started_at<ended and ended_at>started) then raise exception 'This work interval overlaps recorded time';end if;
  insert into public.hourly_time_entries(order_id,actor_id,request_key,kind,seconds,billable,started_at,ended_at,note,source)
  values(p_order,p_actor,p_request,'manual',secs,bill,started,ended,note,'manual');
  update public.hourly_blocks set used_seconds=used_seconds+case when bill then secs else 0 end,nonbillable_seconds=nonbillable_seconds+case when not bill then secs else 0 end where order_id=p_order;
 elsif p_action='credit' then
  if not exists(select 1 from public.staff_members where user_id=p_actor and role in ('owner','admin')) then raise exception 'Owner or admin approval required for time credits';end if;
  select * into e from public.hourly_time_entries where id=(p_data->>'entry_id')::uuid and order_id=p_order and kind<>'credit';
  note=btrim(coalesce(p_data->>'note',''));
  if e.id is null or length(note) not between 1 and 1000 or exists(select 1 from public.hourly_time_entries where reverses_id=e.id) then raise exception 'Choose an uncredited time entry and explain the credit';end if;
  insert into public.hourly_time_entries(order_id,actor_id,request_key,kind,seconds,billable,started_at,ended_at,note,source,reverses_id)
  values(p_order,p_actor,p_request,'credit',-e.seconds,e.billable,e.started_at,e.ended_at,note,'manual-credit',e.id);
  update public.hourly_blocks set used_seconds=used_seconds-case when e.billable then e.seconds else 0 end,nonbillable_seconds=nonbillable_seconds-case when not e.billable then e.seconds else 0 end where order_id=p_order;
 elsif p_action='close' then
  if not exists(select 1 from public.staff_members where user_id=p_actor and role in ('owner','admin')) then raise exception 'Owner or admin reconciliation required';end if;
  note=btrim(coalesce(p_data->>'note',''));
  if length(note) not between 1 and 2000 then raise exception 'Record the unused-time reconciliation decision';end if;
  update public.hourly_timers set state='paused' where order_id=p_order;
  update public.hourly_blocks set state='closed',closed_at=now(),reconciliation_note=note where order_id=p_order;
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'hourly_reconciliation','Engineering time block closed',note||' Unused prepaid seconds: '||(b.authorized_minutes*60-b.used_seconds));
 else raise exception 'Unsupported hourly action';end if;
 if p_action in ('manual','credit','close') or (p_action='start' and record_start) then
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'hourly_work','Engineering time record updated',p_action||' · '||coalesce(p_data->>'note',''));
 end if;
 perform public.hourly_queue_thresholds(p_order);
end $$;

create function public.hourly_reconcile(p_order uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.hourly_flush(p_order);
 perform public.hourly_queue_thresholds(p_order);
end $$;
revoke all on function public.hourly_reconcile(uuid) from public,anon,authenticated;
grant execute on function public.hourly_reconcile(uuid) to service_role;

create function public.protect_hourly_budget() returns trigger language plpgsql security definer set search_path='' as $$
declare b public.hourly_blocks;begin
 if new.item_snapshot->>'hourly_policy_version'='1' then
  select * into b from public.hourly_blocks where order_id=new.id;
  if b.order_id is null then raise exception 'Hourly block unavailable';end if;
  if new.item_snapshot->>'scope' is distinct from b.scope or new.item_snapshot->>'exclusions' is distinct from b.exclusions then raise exception 'Revise scope through the hourly estimate';end if;
  if coalesce(new.item_snapshot->>'tax_mode','none')<>'none' or coalesce((new.item_snapshot->>'tax_bps')::integer,0)<>0 then raise exception 'Hourly tax setup needs a separate approved quote';end if;
  if new.currency<>'USD' then raise exception 'Hourly currency is locked';end if;
  if b.authorized_minutes is not null and new.total_minor<>b.authorized_total_minor and not exists(
   select 1 from public.payment_attempts pa join public.payment_events pe on pe.order_id=pa.order_id and pe.provider='stripe' and pe.event_type='accepted'
   where pa.order_id=new.id and pa.provider='stripe' and pa.state='paid' and pa.coupon_id is not null
    and pa.total_minor=new.total_minor and pa.currency='USD' and pa.coupon_subtotal_minor=pa.total_minor
    and pa.total_minor+pa.discount_minor=b.authorized_total_minor
  ) then raise exception 'Hourly authorized amount is locked';end if;
  if new.payment_status='paid' and old.payment_status is distinct from 'paid' then
   update public.hourly_blocks set funded_total_minor=new.total_minor,discount_minor=greatest(0,authorized_total_minor-new.total_minor) where order_id=new.id;
  end if;
  if (new.status in ('awaiting_payment','in_progress','client_review','completed') or new.payment_status in ('pending','paid')) and b.authorized_at is null then raise exception 'Client hours authorization required';end if;
 end if;return new;
end $$;
create trigger hourly_budget_guard before update on public.client_orders for each row execute function public.protect_hourly_budget();
revoke all on function public.protect_hourly_budget() from public,anon,authenticated;
create function public.protect_hourly_contract() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='contract' and new.status='issued' and exists(select 1 from public.hourly_blocks where order_id=new.order_id and authorized_at is null) then raise exception 'Client must authorize hours before the contract is issued';end if;
 return new;
end $$;
create trigger hourly_contract_guard before insert or update on public.order_documents for each row execute function public.protect_hourly_contract();
revoke all on function public.protect_hourly_contract() from public,anon,authenticated;

revoke all on function public.initialize_hourly_order(),public.hourly_estimate(uuid,uuid,uuid,integer,integer,integer,text,text),public.hourly_authorize(uuid,uuid,uuid,integer,text,text,text),public.hourly_flush(uuid),public.hourly_queue_thresholds(uuid),public.hourly_action(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.hourly_estimate(uuid,uuid,uuid,integer,integer,integer,text,text),public.hourly_authorize(uuid,uuid,uuid,integer,text,text,text),public.hourly_flush(uuid),public.hourly_queue_thresholds(uuid),public.hourly_action(uuid,uuid,uuid,text,jsonb) to service_role;
commit;
