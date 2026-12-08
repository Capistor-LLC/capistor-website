begin;

create table public.checkout_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  kind text not null check (kind in ('percent', 'fixed_usd')),
  value integer not null check (value > 0),
  enabled boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  total_limit integer check (total_limit > 0),
  per_customer_limit integer check (per_customer_limit > 0),
  minimum_minor integer not null default 0 check (minimum_minor >= 0),
  item_id uuid references public.shop_items(id),
  customer_email text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (kind <> 'percent' or value < 100),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
alter table public.checkout_coupons enable row level security;
revoke all on public.checkout_coupons from public, anon, authenticated;
grant select, insert, update on public.checkout_coupons to service_role;

alter table public.payment_attempts
  add column coupon_id uuid references public.checkout_coupons(id),
  add column coupon_subtotal_minor integer check (coupon_subtotal_minor >= 100),
  add column discount_minor integer not null default 0 check (discount_minor >= 0),
  add constraint coupon_attempt_consistent check (
    (coupon_id is null and coupon_subtotal_minor is null and discount_minor = 0)
    or (coupon_id is not null and provider = 'stripe' and coupon_subtotal_minor is not null and discount_minor > 0)
  );
create index payment_attempts_coupon_active on public.payment_attempts(coupon_id, order_id)
  where coupon_id is not null and state in ('created','creating','pending','paid');

create function public.checkout_coupon_quote(p_order uuid, p_client uuid, p_email text, p_code text)
returns table(coupon_id uuid, subtotal_minor integer, discount_minor integer, total_minor integer)
language plpgsql security definer set search_path='' as $$
declare
  o public.client_orders;
  c public.checkout_coupons;
  a public.payment_attempts;
  base integer;
  savings integer;
  tax integer;
  used_total bigint;
  used_customer bigint;
begin
  select * into o from public.client_orders where id=p_order and client_id=p_client;
  if not found or o.status<>'awaiting_payment' or o.payment_status not in ('unpaid','pending')
    or not public.order_agreements_ready(p_order) then raise exception 'Order is not ready for payment'; end if;
  select * into c from public.checkout_coupons where code=p_code for update;
  if not found then raise exception 'Promotion code is unavailable for this order'; end if;
  select * into a from public.payment_attempts
    where order_id=p_order and provider='stripe' and state in ('created','creating','pending');
  if found and a.coupon_id=c.id then
    return query select c.id, a.coupon_subtotal_minor, a.discount_minor, a.total_minor;
    return;
  end if;
  base := (o.item_snapshot->>'price_minor')::integer;
  tax := coalesce((o.item_snapshot->>'tax_bps')::integer, 0);
  if not c.enabled or (c.starts_at is not null and c.starts_at>now())
    or (c.ends_at is not null and c.ends_at<=now()) or o.currency<>'USD'
    or coalesce(o.item_snapshot->>'slug','') like 'private-release-%'
    or (c.item_id is not null and c.item_id<>o.item_id)
    or (c.customer_email is not null and c.customer_email is distinct from lower(p_email))
    or base < c.minimum_minor
    then raise exception 'Promotion code is unavailable for this order'; end if;
  select count(*), count(*) filter (where co.client_id=p_client)
    into used_total,used_customer
    from public.payment_attempts pa join public.client_orders co on co.id=pa.order_id
    where pa.coupon_id=c.id and pa.state in ('created','creating','pending','paid');
  if (c.total_limit is not null and used_total>=c.total_limit)
    or (c.per_customer_limit is not null and used_customer>=c.per_customer_limit)
    then raise exception 'Promotion code is unavailable for this order'; end if;
  savings := case c.kind when 'percent' then round(base::numeric*c.value/100)::integer else c.value end;
  if savings<1 or base-savings<100 then raise exception 'Promotion code is unavailable for this order'; end if;
  return query select c.id, base-savings, savings,
    base-savings+round((base-savings)::numeric*tax/10000)::integer;
end $$;

create function public.reserve_coupon_checkout(p_order uuid, p_client uuid, p_email text, p_code text)
returns public.payment_attempts language plpgsql security definer set search_path='' as $$
declare
  o public.client_orders;
  a public.payment_attempts;
  q record;
begin
  select * into o from public.client_orders where id=p_order and client_id=p_client for update;
  if not found or o.status<>'awaiting_payment' or o.payment_status not in ('unpaid','pending')
    or not public.order_agreements_ready(p_order) then raise exception 'Order is not ready for payment'; end if;
  if exists (select 1 from public.payment_attempts where order_id=p_order and provider<>'stripe' and state in ('created','creating','pending'))
    then raise exception 'A payment is already in progress using another provider'; end if;
  select * into a from public.payment_attempts
    where order_id=p_order and provider='stripe' and state in ('created','creating','pending');
  if found then
    if not exists (select 1 from public.checkout_coupons c where c.id=a.coupon_id and c.code=p_code)
      then raise exception 'A different checkout is already open. Use the existing checkout or wait for it to expire'; end if;
    return a;
  end if;
  select * into q from public.checkout_coupon_quote(p_order,p_client,p_email,p_code);
  insert into public.payment_attempts(order_id,provider,state,currency,total_minor,coupon_id,coupon_subtotal_minor,discount_minor)
    values(p_order,'stripe','created',o.currency,q.total_minor,q.coupon_id,q.subtotal_minor,q.discount_minor)
    returning * into a;
  update public.client_orders set payment_status='pending',updated_at=now() where id=p_order;
  return a;
end $$;

revoke all on function public.checkout_coupon_quote(uuid,uuid,text,text),
  public.reserve_coupon_checkout(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.checkout_coupon_quote(uuid,uuid,text,text),
  public.reserve_coupon_checkout(uuid,uuid,text,text) to service_role;

-- The reserved payment attempt is the authoritative total for discounted Stripe sessions.
create or replace function public.settle_order(p_order uuid,p_provider text,p_event text,p_identity text,p_amount integer,p_currency text,p_attempt uuid default null,p_external_id text default null,p_actor uuid default null,p_invoice jsonb default null) returns boolean language plpgsql security definer set search_path='' as $$
 declare o public.client_orders; a public.payment_attempts; accepted boolean; reversal text; begin
 select * into o from public.client_orders where id=p_order for update;
 if not found then raise exception 'Order missing'; end if;
 if nullif(p_identity,'') is null then raise exception 'Missing payment identity'; end if;
 if p_provider='bank' then
  select * into a from public.payment_attempts where order_id=p_order and provider='bank' and (state='pending' or (state='paid' and external_id=p_identity)) for update;
  p_external_id=p_identity;
 else
  select * into a from public.payment_attempts where id=p_attempt and order_id=p_order and provider=p_provider for update;
 end if;
 if a.id is null or nullif(p_external_id,'') is null or (a.external_id is not null and a.external_id<>p_external_id) then raise exception 'Payment attempt mismatch'; end if;
 if a.total_minor is distinct from p_amount or upper(a.currency) is distinct from upper(p_currency)
   or upper(o.currency) is distinct from upper(p_currency)
   or (a.coupon_id is null and o.total_minor is distinct from p_amount and o.payment_status in ('unpaid','pending'))
 then raise exception 'Payment amount or currency mismatch'; end if;
 if exists(select 1 from public.payment_events where provider=p_provider and (event_id=p_event or (payment_identity=p_identity and event_type in ('accepted','settled'))) and (order_id<>p_order or payment_identity<>p_identity)) then raise exception 'Payment reference already belongs to another payment'; end if;
 if exists(select 1 from public.payment_events where provider=p_provider and payment_identity=p_identity and event_type in ('accepted','settled')) then
  if p_provider='stripe' and p_invoice is not null and exists(select 1 from public.payment_events where order_id=p_order and provider=p_provider and payment_identity=p_identity and event_type='accepted') then
   update public.client_orders set invoice_id=coalesce(invoice_id,p_invoice->>'id'),invoice_url=coalesce(p_invoice->>'url',invoice_url),invoice_pdf=coalesce(p_invoice->>'pdf',invoice_pdf),tax_minor=coalesce((p_invoice->>'tax_minor')::integer,tax_minor) where id=p_order;
  end if;
  return false;
 end if;
 accepted=o.payment_status in ('unpaid','pending') and o.status='awaiting_payment' and public.order_agreements_ready(p_order);
 insert into public.payment_events(provider,event_id,order_id,payment_identity,event_type) values(p_provider,p_event,p_order,p_identity,case when accepted then 'accepted' else 'settled' end);
 update public.payment_attempts set state='paid',external_id=p_external_id where id=a.id;
 if not accepted then
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'payment_review','Additional payment requires reconciliation',p_provider||': '||p_event); return false;
 end if;
 select event_type into reversal from public.payment_events where order_id=p_order and provider=p_provider and payment_identity=p_identity and event_type in ('refunded','partially_refunded','disputed')
 order by array_position(array['partially_refunded','refunded','disputed'],event_type) desc limit 1;
 update public.client_orders set payment_status=coalesce(reversal,'paid'),status=case when reversal is not null then status when item_snapshot->>'kind'='digital' then 'completed' else 'in_progress' end,
 total_minor=p_amount,invoice_id=p_invoice->>'id',invoice_url=p_invoice->>'url',invoice_pdf=p_invoice->>'pdf',tax_minor=(p_invoice->>'tax_minor')::integer,updated_at=now() where id=p_order;
 if reversal is not null then
  insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'payment_review','Reversed payment requires reconciliation',p_provider||': '||p_event); return false;
 end if;
 insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'payment','Payment confirmed',p_provider||': '||p_event);
 if a.coupon_id is not null then
  insert into public.order_events(order_id,kind,title,detail)
   select p_order,'coupon','Promotion applied',c.code||' · '||(a.discount_minor::numeric/100)::numeric(12,2)||' USD off the subtotal'
   from public.checkout_coupons c where c.id=a.coupon_id;
 end if;
 return true;
 end $$;

commit;
