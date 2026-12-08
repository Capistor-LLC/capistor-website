begin;

-- Commercial totals stay in the order currency. Freeze the amount sent to Stripe
-- on the same attempt that reserves the coupon and, where applicable, calendar.
alter table public.payment_attempts
  add column presentment_currency text,
  add column presentment_minor integer,
  add column stripe_refunded_minor integer not null default 0,
  add constraint stripe_presentment_consistent check (
    (presentment_currency is null and presentment_minor is null)
    or (provider='stripe' and currency='USD' and presentment_currency is not null
      and presentment_currency='AED' and presentment_minor is not null
      and total_minor>=100 and presentment_minor between 1 and 99999999
      and presentment_minor=(total_minor::bigint*1469+200)/400)
  ),
  add constraint stripe_refund_consistent check (
    stripe_refunded_minor=0 or (provider='stripe' and stripe_refunded_minor between 1 and coalesce(presentment_minor,total_minor))
  );

create function public.reserve_stripe_checkout(p_order uuid,p_client uuid,p_email text,p_code text,p_currency text)
returns public.payment_attempts language plpgsql security definer set search_path='' as $$
declare
  o public.client_orders;
  a public.payment_attempts;
  next_currency text;
  amount bigint;
begin
  select * into o from public.client_orders where id=p_order and client_id=p_client for update;
  if not found then raise exception 'Order is not ready for payment'; end if;
  if p_currency is not null and (p_currency not in ('USD','AED') or o.currency<>'USD') then
    raise exception 'Unsupported checkout currency';
  end if;
  next_currency=coalesce(p_currency,o.currency);
  select * into a from public.payment_attempts where order_id=p_order and provider='stripe'
    and state in ('created','creating','pending') for update;
  if found and coalesce(a.presentment_currency,a.currency)<>next_currency then
    raise exception 'Checkout currency already locked';
  end if;
  if p_code is null then
    a=public.reserve_payment(p_order,'stripe');
  else
    a=public.reserve_coupon_checkout(p_order,p_client,p_email,p_code);
  end if;
  if p_currency='AED' and a.presentment_currency is null then
    amount=(a.total_minor::bigint*1469+200)/400;
    if o.item_snapshot->>'tax_mode' is distinct from 'none'
      or coalesce((o.item_snapshot->>'tax_bps')::integer,0)<>0
      or a.total_minor<100 or amount>99999999
    then raise exception 'AED checkout is unavailable for this order'; end if;
    update public.payment_attempts set presentment_currency='AED',presentment_minor=amount where id=a.id returning * into a;
  end if;
  return a;
end $$;

-- Preserve the existing ledger, coupon, entitlement and booking settlement.
-- Verify the Stripe currency and amount before it receives the matching USD total.
alter function public.settle_order(uuid,text,text,text,integer,text,uuid,text,uuid,jsonb) rename to settle_order_base;
revoke all on function public.settle_order_base(uuid,text,text,text,integer,text,uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.settle_order(p_order uuid,p_provider text,p_event text,p_identity text,p_amount integer,p_currency text,
  p_attempt uuid default null,p_external_id text default null,p_actor uuid default null,p_invoice jsonb default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  a public.payment_attempts;
  accepted boolean;
begin
  if p_provider='stripe' then
    -- Lock in the same order as reservation and the base settlement.
    perform 1 from public.client_orders where id=p_order for update;
    select * into a from public.payment_attempts where id=p_attempt and order_id=p_order and provider='stripe' for update;
    if a.presentment_currency is not null then
      if a.presentment_minor is distinct from p_amount or a.presentment_currency is distinct from upper(p_currency)
        or coalesce((p_invoice->>'tax_minor')::integer,0)<>0
        or (p_invoice ? 'currency' and a.presentment_currency is distinct from upper(p_invoice->>'currency'))
      then raise exception 'Payment amount or currency mismatch'; end if;
      accepted=public.settle_order_base(p_order,p_provider,p_event,p_identity,a.total_minor,a.currency,p_attempt,p_external_id,p_actor,p_invoice);
      if accepted then
        insert into public.order_events(order_id,kind,title,detail) values(p_order,'payment','Stripe charge in AED',
          (a.presentment_minor::numeric/100)::numeric(12,2)||' AED charged for '||(a.total_minor::numeric/100)::numeric(12,2)||' USD at 3.6725 AED per USD.');
      end if;
      return accepted;
    end if;
  end if;
  return public.settle_order_base(p_order,p_provider,p_event,p_identity,p_amount,p_currency,p_attempt,p_external_id,p_actor,p_invoice);
end $$;

create function public.record_stripe_reversal(p_order uuid,p_attempt uuid,p_identity text,p_event text,
  p_charge_minor integer,p_currency text,p_refunded_minor integer,p_disputed boolean)
returns void language plpgsql security definer set search_path='' as $$
declare a public.payment_attempts;
begin
  perform 1 from public.client_orders where id=p_order for update;
  select * into a from public.payment_attempts where id=p_attempt and order_id=p_order and provider='stripe' for update;
  if not found then raise exception 'Payment attempt mismatch'; end if;
  if coalesce(a.presentment_minor,a.total_minor) is distinct from p_charge_minor
    or upper(coalesce(a.presentment_currency,a.currency)) is distinct from upper(p_currency)
    or p_disputed is null or p_refunded_minor is null or p_refunded_minor<0 or p_refunded_minor>p_charge_minor
    or (not p_disputed and p_refunded_minor=0)
  then raise exception 'Payment amount or currency mismatch'; end if;
  perform public.record_payment_reversal(p_order,p_attempt,p_identity,p_event,
    case when p_disputed then 'disputed' when p_refunded_minor=p_charge_minor then 'refunded' else 'partially_refunded' end);
  update public.payment_attempts set stripe_refunded_minor=greatest(stripe_refunded_minor,p_refunded_minor) where id=a.id;
end $$;

-- A verified provider expiry can also resolve an interrupted request whose
-- Checkout Session ID never made it back to the payment-attempt record.
create function public.expire_stripe_checkout(p_order uuid,p_attempt uuid,p_external_id text,p_amount integer,p_currency text)
returns void language plpgsql security definer set search_path='' as $$
declare a public.payment_attempts;
begin
  if nullif(p_external_id,'') is null then return; end if;
  perform 1 from public.client_orders where id=p_order for update;
  select * into a from public.payment_attempts where id=p_attempt and order_id=p_order and provider='stripe'
    and state in ('created','creating','pending') for update;
  if not found then return; end if;
  if a.external_id is distinct from p_external_id and (a.external_id is not null
    or coalesce(a.presentment_minor,a.total_minor) is distinct from p_amount
    or upper(coalesce(a.presentment_currency,a.currency)) is distinct from upper(p_currency))
  then return; end if;
  update public.payment_attempts set external_id=p_external_id,state='expired' where id=a.id;
end $$;

revoke all on function public.reserve_stripe_checkout(uuid,uuid,text,text,text),
  public.settle_order(uuid,text,text,text,integer,text,uuid,text,uuid,jsonb),
  public.record_stripe_reversal(uuid,uuid,text,text,integer,text,integer,boolean),
  public.expire_stripe_checkout(uuid,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.reserve_stripe_checkout(uuid,uuid,text,text,text),
  public.settle_order(uuid,text,text,text,integer,text,uuid,text,uuid,jsonb),
  public.record_stripe_reversal(uuid,uuid,text,text,integer,text,integer,boolean),
  public.expire_stripe_checkout(uuid,uuid,text,integer,text) to service_role;

commit;
