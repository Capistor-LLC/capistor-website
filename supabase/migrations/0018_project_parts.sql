begin;
-- Private working copies, immutable releases and separate sign-off records.
create table public.project_parts (
 order_id uuid primary key references public.client_orders(id),
 revision uuid not null default gen_random_uuid(),
 working jsonb not null check(jsonb_typeof(working)='object'),
 scene jsonb, published_revision uuid, updated_at timestamptz not null default now()
);
create table public.project_parts_releases (
 order_id uuid not null references public.project_parts(order_id),revision uuid not null, data jsonb not null,
 published_at timestamptz not null default now(),published_by uuid references auth.users(id),primary key(order_id,revision)
);
alter table public.project_parts add foreign key(order_id,published_revision) references public.project_parts_releases(order_id,revision);
create table public.project_parts_responses (
 order_id uuid not null, revision uuid not null,client_id uuid not null references auth.users(id),approved boolean not null,
 comment text not null check(length(comment)<=2000),created_at timestamptz not null default now(), primary key(order_id,revision),
 foreign key(order_id,revision) references public.project_parts_releases(order_id,revision)
);
alter table public.project_parts enable row level security;
alter table public.project_parts_releases enable row level security;
alter table public.project_parts_responses enable row level security;
revoke all on public.project_parts,public.project_parts_releases,public.project_parts_responses from public,anon,authenticated;
grant select,insert on public.project_parts to service_role;
grant select on public.project_parts_releases,public.project_parts_responses to service_role;
create trigger parts_release_immutable before update or delete on public.project_parts_releases for each row execute function public.immutable_record();
create trigger parts_response_immutable before update or delete on public.project_parts_responses for each row execute function public.immutable_record();
create function public.update_project_parts(p_order uuid,p_actor uuid,p_action text,p_revision uuid,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare o public.client_orders; b public.project_parts;
begin
 select * into o from public.client_orders where id=p_order and payment_status='paid' and status not in ('cancelled','completed')
   and item_snapshot->>'kind'='service' and coalesce(item_snapshot->>'booking_required','false')='false' for update;
 if not found then raise exception 'Paid project required';end if;
 select * into b from public.project_parts where order_id=p_order for update;
 if p_action='respond' then
   if o.client_id<>p_actor or b.published_revision is null or b.published_revision is distinct from p_revision then raise exception 'This plan changed';end if;
   insert into public.project_parts_responses(order_id,revision,client_id,approved,comment)
    values(p_order,p_revision,p_actor,(p_data->>'approved')::boolean,p_data->>'comment');
   insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'message',
     case when (p_data->>'approved')::boolean then 'Project direction confirmed' else 'Changes requested to project direction' end,p_data->>'comment');
   return;
 end if;
 if not exists(select 1 from public.staff_members where user_id=p_actor and active and role in ('owner','admin','engineer')) then raise exception 'Staff required';end if;
 if b.revision is distinct from p_revision then raise exception 'Plan changed. Reload before editing'; end if;
 if p_action='save' then
   if b.order_id is null then insert into public.project_parts(order_id,working) values(p_order,p_data);
   else update public.project_parts set working=p_data,revision=gen_random_uuid(),updated_at=now() where order_id=p_order;end if;
 elsif p_action='publish' and b.revision is not null and b.revision is distinct from b.published_revision then
   insert into public.project_parts_releases(order_id,revision,data,published_by)
    values(p_order,b.revision,b.working,p_actor);
   update public.project_parts set published_revision=b.revision where order_id=p_order;
   insert into public.order_events(order_id,actor_id,kind,title,detail) values(p_order,p_actor,'update','Parts and project plan updated','Open the parts tab to review the latest plan.');
 else raise exception 'Save a new draft before publishing'; end if;
end $$;
revoke all on function public.update_project_parts(uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.update_project_parts(uuid,uuid,text,uuid,jsonb) to service_role;
commit;
