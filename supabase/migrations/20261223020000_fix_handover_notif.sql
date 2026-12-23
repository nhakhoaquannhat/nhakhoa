-- Sửa lỗi có sẵn từ bản gốc: 'invalid UNION/INTERSECT/EXCEPT ORDER BY clause' khiến
-- Content/Media không bao giờ nhận thông báo bàn giao. Chỉ bọc UNION trong subquery, logic giữ nguyên.
CREATE OR REPLACE FUNCTION public.get_my_content_media_handover_notifications()
 RETURNS TABLE(notification_key text, title text, body text, target_view text, created_at timestamp with time zone, is_read boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 if auth.uid() is null or not public.has_effective_permission_v2('own_orders') then raise exception 'not_allowed';end if;
 return query
 select * from (
 select 'content-handover:'||o.id::text,'Bàn giao Content','Content đã hoàn thành: '||o.title,'Công việc của tôi'::text,coalesce(o.content_done_at,o.updated_at),(r.notification_key is not null)
 from public.marketing_orders o left join public.workspace_notification_reads r on r.user_id=auth.uid() and r.notification_key='content-handover:'||o.id::text
 where o.media_assignee=auth.uid() and o.content_done=true
 union all
 select 'media-handover:'||o.id::text,'Bàn giao Media','Media đã hoàn thành sản phẩm: '||o.title,'Công việc của tôi'::text,coalesce(o.media_done_at,o.media_result_submitted_at,o.updated_at),(r.notification_key is not null)
 from public.marketing_orders o left join public.workspace_notification_reads r on r.user_id=auth.uid() and r.notification_key='media-handover:'||o.id::text
 where o.content_assignee=auth.uid() and o.media_done=true
 ) x order by 5 desc limit 20;
end $function$
;
