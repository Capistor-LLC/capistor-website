create function public.change_consultation_and_notify(
  p_id uuid, p_actor uuid, p_status text, p_slot uuid, p_url text, p_notes text
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not public.change_consultation(p_id,p_actor,p_status,p_slot,p_url,p_notes) then
    return false;
  end if;
  if p_slot is not null then
    insert into public.notification_outbox(order_id,recipient_user_id,channel,template_key,payload)
      select order_id,client_id,'email','appointment_rescheduled','{}'::jsonb
      from public.appointments where id=p_id;
  end if;
  return true;
end $$;
revoke all on function public.change_consultation_and_notify(uuid,uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.change_consultation_and_notify(uuid,uuid,text,uuid,text,text) to service_role;
