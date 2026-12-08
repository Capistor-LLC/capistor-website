begin;

create table public.order_feedback (
  order_id uuid primary key references public.client_orders(id),
  client_id uuid not null references auth.users(id),
  stars integer not null check (stars between 1 and 5),
  clarity integer check (clarity between 1 and 5),
  communication integer check (communication between 1 and 5),
  delivery integer check (delivery between 1 and 5),
  comment text not null default '' check (length(comment) <= 4000),
  allow_testimonial boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.order_feedback enable row level security;
revoke all on public.order_feedback from public,anon,authenticated;
grant select, insert on public.order_feedback to service_role;

create unique index order_completion_email_once on public.notification_outbox(order_id)
  where channel='email' and template_key='order_completed_feedback';

create function public.queue_order_completion_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='completed' and new.payment_status='paid'
    and (old.status<>'completed' or old.payment_status<>'paid') then
    insert into public.notification_outbox(order_id,recipient_user_id,channel,template_key,payload)
      values(new.id,new.client_id,'email','order_completed_feedback','{}'::jsonb)
      on conflict (order_id) where channel='email' and template_key='order_completed_feedback' do nothing;
  end if;
  return new;
end $$;
revoke all on function public.queue_order_completion_email() from public,anon,authenticated;
create trigger order_completion_email after update of status,payment_status on public.client_orders
  for each row execute function public.queue_order_completion_email();

create function public.submit_order_feedback(
  p_order uuid, p_client uuid, p_stars integer, p_clarity integer, p_communication integer,
  p_delivery integer, p_comment text, p_allow_testimonial boolean
)
returns public.order_feedback language plpgsql security definer set search_path='' as $$
declare
  o public.client_orders;
  reply public.order_feedback;
begin
  select * into o from public.client_orders where id=p_order and client_id=p_client for update;
  if not found or o.status<>'completed' or o.payment_status<>'paid' then
    raise exception 'Feedback is available for completed, paid orders';
  end if;
  insert into public.order_feedback(order_id,client_id,stars,clarity,communication,delivery,comment,allow_testimonial)
    values(p_order,p_client,p_stars,p_clarity,p_communication,p_delivery,p_comment,p_allow_testimonial)
    on conflict (order_id) do nothing returning * into reply;
  if reply.order_id is null then
    select * into reply from public.order_feedback where order_id=p_order;
  end if;
  return reply;
end $$;
revoke all on function public.submit_order_feedback(uuid,uuid,integer,integer,integer,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.submit_order_feedback(uuid,uuid,integer,integer,integer,integer,text,boolean) to service_role;

commit;
