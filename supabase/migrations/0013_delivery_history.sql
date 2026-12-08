-- Preserve delivery checklist revisions and exact file review decisions.
begin;

create table public.delivery_check_revisions (
 target_id uuid not null,
 version uuid primary key,
 revision integer not null check(revision>0),
 rows jsonb not null check(jsonb_typeof(rows)='array' and jsonb_array_length(rows)<=60),
 updated_at timestamptz not null default now(),
 updated_by uuid references auth.users(id),
 unique(target_id,revision)
);
alter table public.delivery_check_revisions enable row level security;
revoke all on public.delivery_check_revisions from public,anon,authenticated;
grant select,insert on public.delivery_check_revisions to service_role;
create trigger delivery_checks_immutable before update or delete on public.delivery_check_revisions
for each row execute function public.immutable_record();

create function public.publish_delivery_checks(
 p_target uuid,p_actor uuid,p_version uuid,p_rows jsonb,p_legacy jsonb default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare previous public.delivery_check_revisions; next_version uuid:=gen_random_uuid(); next_revision integer;
begin
 if not exists(select 1 from public.staff_members where user_id=p_actor and active and role in ('owner','admin','engineer')) then
  raise exception 'Engineering staff access required';
 end if;
 if not exists(select 1 from public.client_orders where id=p_target) and not exists(
  select 1 from public.shop_items where id=p_target and slug='private-release-'||p_target::text and not published and kind='digital'
 ) then raise exception 'Delivery target unavailable'; end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'Invalid delivery checks'; end if;
 if jsonb_array_length(p_rows)>60 then raise exception 'Too many delivery checks'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where
  jsonb_typeof(r)<>'object' or jsonb_typeof(r->'label') is distinct from 'string' or
  length(btrim(r->>'label')) not between 1 and 125 or
  (r->>'status') is null or (r->>'status') not in ('pending','passed','completed','attention','na')
 ) or (select count(distinct lower(btrim(r->>'label'))) from jsonb_array_elements(p_rows) r)<>jsonb_array_length(p_rows)
 then raise exception 'Invalid delivery checks'; end if;
 perform pg_advisory_xact_lock(hashtextextended('delivery-checks:'||p_target::text,0));
 select * into previous from public.delivery_check_revisions where target_id=p_target order by revision desc limit 1;
 -- Import the previously stored private R2 report once, keeping its real version and date.
 if not found and p_legacy is not null then
  if p_version is distinct from (p_legacy->>'version')::uuid then raise exception 'Checklist version changed'; end if;
  insert into public.delivery_check_revisions(target_id,version,revision,rows,updated_at,updated_by)
  values(p_target,(p_legacy->>'version')::uuid,1,p_legacy->'rows',(p_legacy->>'updatedAt')::timestamptz,
   (select id from auth.users where id=(p_legacy->>'updatedBy')::uuid)) returning * into previous;
 end if;
 if previous.version is distinct from p_version then raise exception 'Checklist version changed'; end if;
 next_revision=coalesce(previous.revision,0)+1;
 insert into public.delivery_check_revisions(target_id,version,revision,rows,updated_by)
 values(p_target,next_version,next_revision,p_rows,p_actor);
 insert into public.order_events(order_id,actor_id,kind,title,detail)
 select id,p_actor,'delivery_checks','Delivery checks published',
  'Revision '||next_revision||' · '||jsonb_array_length(p_rows)||' checks. Earlier results remain in the revision history.'
 from public.client_orders where id=p_target;
 return next_version;
end $$;
revoke all on function public.publish_delivery_checks(uuid,uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.publish_delivery_checks(uuid,uuid,uuid,jsonb,jsonb) to service_role;

create table public.project_file_reviews (
 id uuid primary key default gen_random_uuid(),
 file_id uuid not null references public.project_files(id),
 reviewed_by uuid not null references auth.users(id),
 status text not null check(status in ('approved','rejected')),
 note text not null,
 created_at timestamptz not null default now()
);
create index file_reviews_history on public.project_file_reviews(file_id,created_at,id);
alter table public.project_file_reviews enable row level security;
revoke all on public.project_file_reviews from public,anon,authenticated;
grant select,insert on public.project_file_reviews to service_role;
create trigger file_reviews_immutable before update or delete on public.project_file_reviews
for each row execute function public.immutable_record();
insert into public.project_file_reviews(file_id,reviewed_by,status,note,created_at)
select id,reviewed_by,status,review_note,coalesce(reviewed_at,created_at)
from public.project_files where status in ('approved','rejected') and reviewed_by is not null;

create function public.review_project_file(p_file uuid,p_actor uuid,p_status text,p_note text)
returns boolean language plpgsql security definer set search_path='' as $$
declare f public.project_files;
begin
 if not exists(select 1 from public.staff_members where user_id=p_actor and active and role in ('owner','admin','engineer')) then
  raise exception 'Engineering staff access required';
 end if;
 if p_status is null or p_status not in ('approved','rejected') or p_note is null or length(btrim(p_note)) not between 1 and 2000 then
  raise exception 'A review decision and findings are required';
 end if;
 select * into f from public.project_files where id=p_file for update;
 if not found or f.status='uploading' then raise exception 'Upload is not complete'; end if;
 if f.status=p_status and f.review_note=p_note then return false; end if;
 update public.project_files set status=p_status,review_note=p_note,reviewed_by=p_actor,reviewed_at=now() where id=p_file;
 insert into public.project_file_reviews(file_id,reviewed_by,status,note) values(p_file,p_actor,p_status,p_note);
 if f.order_id is not null then
  insert into public.order_events(order_id,actor_id,kind,title,detail)
  values(f.order_id,p_actor,'file',case when p_status='approved' then 'File released' else 'File rejected' end,
   f.filename||' · version '||f.version_label||' · SHA-256 '||f.sha256||': '||p_note);
 end if;
 return true;
end $$;
revoke all on function public.review_project_file(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.review_project_file(uuid,uuid,text,text) to service_role;

create function public.protect_file_identity() returns trigger language plpgsql set search_path='' as $$
begin
 if row(new.id,new.order_id,new.item_id,new.uploaded_by,new.filename,new.mime,new.size_bytes,new.sha256,new.object_key,new.stage_key,new.version_label,new.created_at)
  is distinct from row(old.id,old.order_id,old.item_id,old.uploaded_by,old.filename,old.mime,old.size_bytes,old.sha256,old.object_key,old.stage_key,old.version_label,old.created_at)
 then raise exception 'File versions are immutable; upload a new revision'; end if;
 return new;
end $$;
create trigger file_identity_immutable before update on public.project_files for each row execute function public.protect_file_identity();

commit;
