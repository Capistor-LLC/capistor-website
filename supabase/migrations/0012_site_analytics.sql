begin;

-- Consent analytics are separate from immutable operational customer records.
create table if not exists public.website_events (
  event_id uuid primary key,
  browser_id uuid not null,
  event_type text not null check (event_type in (
    'visit','product_view','product_click','checkout_start','checkout_details',
    'checkout_abandoned','policy_view','document_load','route_transition'
  )),
  page text not null check (page ~ '^/[a-z0-9/-]{0,150}$'),
  language text not null check (language in ('en','ar')),
  search_source text check (search_source in ('google_ads','google_referral')),
  elapsed_ms integer check (elapsed_ms between 1 and 120000),
  ttfb_ms integer check (ttfb_ms between 1 and elapsed_ms),
  created_at timestamptz not null default now()
);
create index if not exists website_events_created_at on public.website_events(created_at);
alter table public.website_events enable row level security;
revoke all on public.website_events from public, anon, authenticated;
grant insert, select, delete on public.website_events to service_role;

create table if not exists public.website_probe_sources (
  name text primary key check (name = 'github-actions'),
  key_hash bytea not null check (octet_length(key_hash) = 32)
);
alter table public.website_probe_sources enable row level security;
revoke all on public.website_probe_sources from public, anon, authenticated;

create table if not exists public.website_probes (
  source text not null references public.website_probe_sources(name),
  run_id text not null check (run_id ~ '^[0-9]{1,22}:[0-9]{1,4}$'),
  target text not null check (target in ('homepage','catalogue')),
  outcome text not null check (outcome in ('ok','http_error','unexpected_body','timeout','network_error')),
  http_status smallint check (http_status between 100 and 599),
  elapsed_ms integer not null check (elapsed_ms between 1 and 20000),
  observed_at timestamptz not null default now(),
  primary key(source, run_id, target)
);
create index if not exists website_probes_observed_at on public.website_probes(observed_at);
alter table public.website_probes enable row level security;
revoke all on public.website_probes from public, anon, authenticated;
grant select, delete on public.website_probes to service_role;

-- Accept only authenticated readings from the independent monitor. It needs
-- no service-role credential and cannot read observations or customer data.
create or replace function public.record_website_probe(
  p_key text, p_run_id text, p_target text, p_outcome text,
  p_http_status smallint, p_elapsed_ms integer
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_key is null or p_key !~ '^[a-f0-9]{64}$' or not exists (
    select 1 from public.website_probe_sources
    where name = 'github-actions'
      and key_hash = pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8'))
  ) then
    raise exception 'Monitor authentication failed' using errcode = '42501';
  end if;
  insert into public.website_probes (source, run_id, target, outcome, http_status, elapsed_ms)
  values ('github-actions', p_run_id, p_target, p_outcome, p_http_status, p_elapsed_ms)
  on conflict (source, run_id, target) do nothing;
  return true;
end;
$$;
revoke all on function public.record_website_probe(text,text,text,text,smallint,integer) from public, anon, authenticated;
grant execute on function public.record_website_probe(text,text,text,text,smallint,integer) to anon;

create or replace function public.website_analytics_overview()
returns jsonb language sql stable set search_path = '' as $$
  with event_window as (
    select * from public.website_events where created_at >= now() - interval '30 days'
  ), visits as (
    select page, language, count(*) as views, count(distinct browser_id) as browsers
    from event_window where event_type = 'visit' group by page, language
  ), timings as (
    select page, language,
      count(*) filter (where event_type = 'document_load') as document_samples,
      round(percentile_cont(0.75) within group (order by elapsed_ms) filter
        (where event_type = 'document_load')) as document_p75_ms,
      round(percentile_cont(0.75) within group (order by ttfb_ms) filter
        (where event_type = 'document_load')) as ttfb_p75_ms,
      count(*) filter (where event_type = 'route_transition') as transition_samples,
      round(percentile_cont(0.75) within group (order by elapsed_ms) filter
        (where event_type = 'route_transition')) as transition_p75_ms
    from event_window where event_type in ('document_load','route_transition') group by page, language
  ), pages as (
    select visits.*, views - browsers as repeat_views,
      coalesce(document_samples, 0) as document_samples, document_p75_ms, ttfb_p75_ms,
      coalesce(transition_samples, 0) as transition_samples, transition_p75_ms
    from visits left join timings using (page, language)
    order by views desc, page limit 100
  ), browser_visits as (
    select browser_id, count(*) as visits from event_window where event_type = 'visit' group by browser_id
  ), funnel as (
    select event_type, count(*) as events from event_window
    where event_type not in ('visit','document_load','route_transition') group by event_type
  ), sources as (
    select coalesce(search_source, 'other') as source, count(*) as views
    from event_window where event_type = 'visit' group by search_source
  ), production_orders as (
    select count(*) filter (where payment_status = 'paid') as paid,
      count(*) filter (where status = 'completed') as completed
    from public.client_orders where created_at >= now() - interval '30 days'
  ), targets as (
    select * from (values ('homepage'::text), ('catalogue'::text)) as target_list(target)
  ), observation_windows as (
    select date_bin('10 minutes', now(), timestamptz '2000-01-01 00:07:00+00') as latest_start
  ), monitor_summary as (
    select t.target, count(p.run_id) filter (where p.observed_at >= now() - interval '30 days') as checks,
      count(*) filter (where p.outcome = 'ok' and p.observed_at >= now() - interval '30 days') as passed,
      count(*) filter (where p.outcome <> 'ok' and p.observed_at >= now() - interval '30 days') as failed,
      round(percentile_cont(0.75) within group (order by p.elapsed_ms) filter (where p.outcome = 'ok' and p.observed_at >= now() - interval '30 days')) as latency_p75_ms,
      max(p.observed_at) as last_checked_at,
      count(distinct date_bin('10 minutes', p.observed_at, timestamptz '2000-01-01 00:07:00+00')) filter (
        where p.observed_at >= w.latest_start - interval '30 days' and p.observed_at < w.latest_start
      ) as covered_windows,
      (array_agg(p.outcome order by p.observed_at desc))[1] as latest_outcome
    from targets t cross join observation_windows w
    left join public.website_probes p on p.target = t.target and p.observed_at >= w.latest_start - interval '30 days'
    group by t.target
  ), observations as (
    select target, observed_at, outcome, run_id,
      lag(observed_at) over w as previous_at, lag(outcome) over w as previous_outcome,
      lead(observed_at) over w as next_at, lead(outcome) over w as next_outcome
    from public.website_probes where observed_at >= now() - interval '30 days'
    window w as (partition by target order by observed_at, run_id)
  ), numbered_checks as (
    select *, sum(case when previous_outcome = 'ok' or previous_at is null or observed_at - previous_at > interval '25 minutes' then 1 else 0 end)
      over (partition by target order by observed_at, run_id) as streak
    from observations
  ), failure_windows as (
    select target, min(observed_at) as first_failed_at, max(observed_at) as last_failed_at, count(*) as failed_checks,
      max(next_at) filter (where next_outcome = 'ok' and next_at - observed_at <= interval '25 minutes') as next_success_at
    from numbered_checks where outcome <> 'ok' group by target, streak
    order by max(observed_at) desc limit 10
  ), monitor_history as (
    select target, outcome, http_status, elapsed_ms, observed_at
    from public.website_probes where observed_at >= now() - interval '30 days' and outcome <> 'ok'
    order by observed_at desc limit 15
  )
  select jsonb_build_object(
    'generated_at', now(), 'window_days', 30,
    'views', (select coalesce(sum(visits), 0) from browser_visits),
    'browsers', (select count(*) from browser_visits),
    'returning_browsers', (select count(*) from browser_visits where visits > 1),
    'pages', (select coalesce(jsonb_agg(to_jsonb(p) order by p.views desc, p.page), '[]'::jsonb) from pages p),
    'funnel', (select coalesce(jsonb_agg(to_jsonb(f) order by f.event_type), '[]'::jsonb) from funnel f),
    'sources', (select coalesce(jsonb_agg(to_jsonb(s) order by s.views desc), '[]'::jsonb) from sources s),
    'orders', (select to_jsonb(o) from production_orders o),
    'monitors', (select jsonb_agg(to_jsonb(m) order by m.target) from monitor_summary m),
    'expected_check_windows', 4320,
    'failure_windows', (select coalesce(jsonb_agg(to_jsonb(w) order by w.last_failed_at desc), '[]'::jsonb) from failure_windows w),
    'failed_checks', (select coalesce(jsonb_agg(to_jsonb(h) order by h.observed_at desc), '[]'::jsonb) from monitor_history h)
  );
$$;
revoke all on function public.website_analytics_overview() from public, anon, authenticated;
grant execute on function public.website_analytics_overview() to service_role;

create or replace function public.purge_website_observations()
returns void language sql security definer set search_path = '' as $$
  delete from public.website_events where created_at < now() - interval '30 days';
  delete from public.website_probes where observed_at < now() - interval '180 days';
  delete from public.api_limits where key like 'site-analytics:%' and resets_at < now();
$$;
revoke all on function public.purge_website_observations() from public, anon, authenticated;
grant execute on function public.purge_website_observations() to service_role;

commit;
