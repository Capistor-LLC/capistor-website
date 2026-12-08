do $$
declare buyer uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();wrong uuid:=gen_random_uuid();
 parent uuid:=gen_random_uuid(); bill uuid:=gen_random_uuid(); pf uuid:=gen_random_uuid(); src uuid; plan uuid;
begin
 insert into auth.users(id,email,email_confirmed_at) values(buyer,'example@test.invalid',now()),(wrong,'wrong@test.invalid',now()),(staff,'owner@test.invalid',now());
 insert into public.staff_members(user_id,role,active) values(staff,'owner',true);
 insert into public.shop_items(id,slug,title,kind,summary,price_minor,scope,exclusions,license_text)
 values(pf,'private-release-'||pf,'Example','digital','Example',6000,'Design','None','Standard licence');
 if not exists(select 1 from public.shop_items where id=pf and license_text like 'You retain all rights%') then raise exception 'Wrong ownership';end if;
 begin update public.shop_items set published=true where id=pf;raise exception 'Listed for sale' using errcode='XX000';exception when check_violation then null;end;
 select id into src from public.shop_items where slug='hourly-engineering';
 insert into public.client_orders(id,client_id,item_id,item_snapshot,client_name,billing_address,brief,request_key,total_minor,currency,status,payment_status,accepted_terms)
 values(parent,buyer,src,'{"kind":"service","booking_required":false}','Demo','Here','Example',gen_random_uuid(),6000,'USD','in_progress','paid','Test');
 insert into public.project_files(id,order_id,uploaded_by,filename,mime,size_bytes,sha256,object_key,stage_key,status,version_label)
 values(pf,parent,staff,'Board.zip','application/zip',900,'sha','example-1','example-2','approved','2');
 perform public.update_project_parts(parent,staff,'save',null,'{"summary":"Example"}');
 select revision into plan from public.project_parts where order_id=parent;
 if exists(select 1 from public.order_events where order_id=parent) or exists(select 1 from public.project_parts_releases where order_id=parent) then raise exception 'Draft escaped';end if;
 begin perform public.update_project_parts(parent,wrong,'publish',plan,'{}');raise exception 'unauthorized' using errcode='XX000';exception when raise_exception then null;end;
 perform public.update_project_parts(parent,staff,'publish',plan,'{}');
 begin perform public.update_project_parts(parent,wrong,'respond',plan,'{"approved":true,"comment":"bad"}');raise exception 'wrong actor' using errcode='XX000';exception when raise_exception then null;end;
 perform public.update_project_parts(parent,buyer,'respond',plan,'{"approved":true,"comment":"ok"}');
 if exists(select 1 from public.notification_outbox where order_id=parent) then raise exception 'Unexpected email';end if;
 insert into public.client_orders(id,client_id,item_id,item_snapshot,client_name,billing_address,brief,request_key,total_minor,currency,status,accepted_terms)
 values(bill,buyer,src,jsonb_build_object('slug','hourly-engineering','kind','service','hourly_policy_version','1','project_revision',jsonb_build_object('parent_id',parent,'source_id',parent,'base','2','kind','next','target','V3.0')),'Demo','Here','Example',gen_random_uuid(),6000,'USD','scoping','Test');
 if (select parent_project_id from public.client_orders where id=bill) is distinct from parent or not exists(select 1 from public.hourly_blocks where order_id=bill) then raise exception 'Missing parent or meter';end if;
 begin update public.client_orders set parent_project_id=null where id=bill;raise exception 'Unlinked' using errcode='XX000';exception when raise_exception then null;end;
 begin
 insert into public.client_orders(id,client_id,item_id,item_snapshot,client_name,billing_address,brief,request_key,total_minor,currency,status,accepted_terms)
 select gen_random_uuid(),wrong,src,item_snapshot,'Wrong','Here','Example',gen_random_uuid(),6000,'USD','scoping','Test' from public.client_orders where id=bill;
 raise exception 'Unauthorised revision' using errcode='XX000';exception when raise_exception then null;end;
 update public.client_orders set status='completed' where id=parent;
 if not exists(select 1 from public.notification_outbox where order_id=parent and not_before-created_at=interval '72 hours') then raise exception 'Feedback must be delayed';end if;
 perform public.submit_order_feedback(parent,buyer,5,null,null,null,'Good',false);
 if not exists(select 1 from public.notification_outbox where order_id=parent and status='cancelled') then raise exception 'Reminder was not suppressed';end if;
end $$;
