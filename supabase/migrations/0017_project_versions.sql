begin;
-- A paid order is the project. Each accepted follow-on has independent accounting,
-- consent and access control, but can never be re-parented or listed as a new project.
alter table public.client_orders add column parent_project_id uuid references public.client_orders(id);
create index project_revisions on public.client_orders(parent_project_id,created_at) where parent_project_id is not null;
create function public.bind_project_revision() returns trigger language plpgsql security definer set search_path='' as $$
declare parent public.client_orders; rev jsonb; source_id uuid;
begin
  rev:=new.item_snapshot->'project_revision';
  if tg_op='UPDATE' then
    if new.parent_project_id is distinct from old.parent_project_id or rev is distinct from old.item_snapshot->'project_revision' or
      (old.parent_project_id is not null and old.client_id is distinct from new.client_id) then raise exception 'The project link is permanent'; end if;
    return new;
  end if;
  if rev is null then
    if new.parent_project_id is not null then raise exception 'Missing project details';end if;
    return new;
  end if;
  if new.item_snapshot->>'slug' is distinct from 'hourly-engineering' or new.item_snapshot->>'hourly_policy_version' is distinct from '1'
    or coalesce(rev->>'kind','') not in ('next','amend','silkscreen','hole','variant')
    or coalesce(length(btrim(rev->>'base')),0) not between 1 and 50
    or coalesce(length(btrim(rev->>'target')),0) not between 1 and 70 then raise exception 'Invalid revision request'; end if;
  select * into parent from public.client_orders where id=(rev->>'parent_id')::uuid and client_id=new.client_id and parent_project_id is null
    and payment_status='paid' and status<>'cancelled' and (item_snapshot->>'slug'='private-release-'||item_id::text
      or (item_snapshot->>'kind'='service' and coalesce(item_snapshot->>'booking_required','false')='false')) for update;
  if parent.id is null then raise exception 'Project unavailable';end if;
  source_id:=(rev->>'source_id')::uuid;
  if not exists(select 1 from public.client_orders s where s.id=source_id and s.client_id=new.client_id and s.payment_status='paid' and s.status<>'cancelled'
    and (s.id=parent.id or s.parent_project_id=parent.id) and exists(
     select 1 from public.project_files f where f.status='approved' and f.version_label=rev->>'base'
     and (f.order_id=s.id or exists(select 1 from public.order_entitlements e where e.order_id=s.id and e.file_id=f.id))))
    then raise exception 'Source version not available';end if;
  new.parent_project_id:=parent.id;
  return new;
end $$;
create trigger revision_link before insert or update on public.client_orders for each row execute function public.bind_project_revision();
create function public.log_project_revision() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.parent_project_id is not null then
    insert into public.order_events(order_id,actor_id,kind,title,detail) values
      (new.parent_project_id,new.client_id,'revision_request','Change requested · '||(new.item_snapshot->'project_revision'->>'target'),new.brief);
  end if;
  return new;
end $$;
create trigger revision_received after insert on public.client_orders for each row execute function public.log_project_revision();
revoke all on function public.bind_project_revision(),public.log_project_revision() from public,anon,authenticated;
-- Preserve the exact checkout record and acceptance hash. Record a distinct clarification
-- on commissioned work. Nothing is sent and no historical order or file is rewritten.
create table public.commissioned_rights (
 order_id uuid primary key references public.client_orders(id), statement text not null, recorded_at timestamptz not null default now()
);
alter table public.commissioned_rights enable row level security;
revoke all on public.commissioned_rights from public,anon,authenticated;
grant select on public.commissioned_rights to service_role;
create trigger immutable_rights before update or delete on public.commissioned_rights for each row execute function public.immutable_record();
insert into public.commissioned_rights(order_id,statement)
select o.id,'You retain all rights to your commissioned design and its deliverables, including the right to modify, manufacture, sell and distribute them. Capistor retains no ownership or resale rights. This replaces the digital shop restrictions shown at checkout for this project.'
from public.client_orders o join public.shop_items s on o.item_id=s.id
where o.id=s.id and s.slug='private-release-'||s.id::text and not s.published and o.payment_status='paid';
update public.shop_items set license_text='You retain all rights to your commissioned design and its deliverables, including the right to modify, manufacture, sell and distribute them. Capistor retains no ownership or resale rights.'
where slug='private-release-'||id::text and not published;
alter table public.shop_items add constraint private_releases_never_for_sale check (slug not like 'private-release-%' or not published);
-- Future commissioned releases use ownership terms before the client sees checkout.
create function public.set_commissioned_terms() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and old.slug like 'private-release-%' and new.slug is distinct from old.slug then
   raise exception 'Private delivery cannot be converted into a shop product';
 end if;
 if new.slug like 'private-release-%' then
   new.license_text:='You retain all rights to your commissioned design and its deliverables, including the right to modify, manufacture, sell and distribute them. Capistor retains no ownership or resale rights.';
 end if;
 return new;
end $$;
revoke all on function public.set_commissioned_terms() from public,anon,authenticated;
create trigger commissioned_terms before insert or update on public.shop_items for each row execute function public.set_commissioned_terms();
commit;
