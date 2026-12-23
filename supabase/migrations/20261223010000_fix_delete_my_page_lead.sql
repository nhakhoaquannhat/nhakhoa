-- Sửa lỗi có sẵn từ bản gốc: Trực Page xóa Data của mình trong 60 phút bị lỗi khóa ngoại
-- lead_data_events_lead_id_fkey. Giữ nguyên mọi điều kiện cũ; bổ sung lưu vết vào
-- lead_deletion_audit và xóa sự kiện Data tương ứng (giống delete_customer_profile_admin).
CREATE OR REPLACE FUNCTION public.delete_my_page_lead(p_lead_id bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_lead public.leads%rowtype; v_related jsonb;
begin
  if not public.has_effective_permission_v2('customer_delete') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  select * into v_lead from public.leads where id = p_lead_id for update;
  if not found or v_lead.page_owner <> auth.uid() then raise exception 'not_allowed'; end if;
  if now() > v_lead.created_at + interval '60 minutes' then raise exception 'delete_window_expired'; end if;
  if exists(select 1 from public.appointments where lead_id = p_lead_id)
     or exists(select 1 from public.sales_revenue where lead_id = p_lead_id)
     or exists(select 1 from public.sales_data_handover_leads where lead_id = p_lead_id)
     or exists(select 1 from public.live_session_leads where lead_id = p_lead_id) then
    raise exception 'lead_already_processed';
  end if;
  select jsonb_build_object(
    'lead_contacts', coalesce((select jsonb_agg(to_jsonb(x)) from public.lead_contacts x where x.lead_id=p_lead_id), '[]'::jsonb),
    'lead_data_events', coalesce((select jsonb_agg(to_jsonb(x)) from private.lead_data_events x where x.lead_id=p_lead_id), '[]'::jsonb),
    'lead_assignments', coalesce((select jsonb_agg(to_jsonb(x)) from public.lead_assignments x where x.lead_id=p_lead_id), '[]'::jsonb),
    'source', 'delete_my_page_lead'
  ) into v_related;
  insert into public.lead_deletion_audit (lead_id, deleted_by, reason, lead_snapshot, related_snapshot)
  values (v_lead.id, auth.uid(), 'Trực Page xóa Data trong 60 phút', to_jsonb(v_lead), v_related);
  delete from private.lead_data_events where lead_id = p_lead_id;
  delete from public.lead_history where lead_id = p_lead_id;
  delete from public.lead_contacts where lead_id = p_lead_id;
  delete from public.leads where id = p_lead_id;
  return true;
end
$function$;
