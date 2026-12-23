-- KIỂM THỬ NGHIỆP VỤ TỰ HỦY (KHÔNG ĐỂ LẠI DỮ LIỆU)
-- Toàn bộ chạy trong một khối DO; cuối khối RAISE EXCEPTION để PostgreSQL rollback mọi thay đổi.
-- Kết quả trả về trong thông báo lỗi dạng 'TEST_RESULT:<json>'.
-- Người dùng/dữ liệu giả đều mang tiền tố [TEST].
do $test$
declare
  r jsonb := '[]'::jsonb;
  u_page uuid := gen_random_uuid(); u_ads uuid := gen_random_uuid(); u_sales uuid := gen_random_uuid();
  u_sales2 uuid := gen_random_uuid(); u_live uuid := gen_random_uuid(); u_bgd uuid := gen_random_uuid();
  u_off uuid := gen_random_uuid(); u_tele uuid := gen_random_uuid();
  v jsonb; lead1 bigint; lead2 bigint; lead3 bigint; ok boolean; msg text; n int; sess bigint;
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;

  
begin
  -- ===== Chuẩn bị người dùng giả =====
  insert into auth.users (id, email, aud, role, email_confirmed_at, raw_user_meta_data)
  select x.id, x.email, 'authenticated', 'authenticated', now(), jsonb_build_object('full_name', x.name)
  from (values (u_page,'test.page@test.invalid','[TEST] Page'),(u_ads,'test.ads@test.invalid','[TEST] Ads'),
               (u_sales,'test.sales@test.invalid','[TEST] Sales 1'),(u_sales2,'test.sales2@test.invalid','[TEST] Sales 2'),
               (u_live,'test.live@test.invalid','[TEST] Live'),(u_bgd,'test.bgd@test.invalid','[TEST] BGĐ'),
               (u_off,'test.off@test.invalid','[TEST] Nghỉ việc'),(u_tele,'test.tele@test.invalid','[TEST] Telesale')) x(id,email,name);
  insert into public.profiles (id, full_name, role, department, department_id, active, must_set_password) values
    (u_page,'[TEST] Page','page','Trực Page',4,true,false),
    (u_ads,'[TEST] Ads','ads','Chạy Ads',3,true,false),
    (u_sales,'[TEST] Sales 1','sales','Chuyển đổi',5,true,false),
    (u_sales2,'[TEST] Sales 2','sales','Chuyển đổi',5,true,false),
    (u_live,'[TEST] Live','live','Livestream',8,true,false),
    (u_bgd,'[TEST] BGĐ','bgd','BGĐ',1,true,false),
    (u_off,'[TEST] Nghỉ việc','sales','Chuyển đổi',5,false,false),
    (u_tele,'[TEST] Telesale','telesale','Telesale',9,true,false);

  -- ===== T3. Nhập khách hàng (Trực Page nhập, gán Ads + Sales) =====
  perform set_config('request.jwt.claims', json_build_object('sub',u_page,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select public.create_lead_secure('[TEST] Khách A','0900000001','Facebook',u_ads,u_sales,'Implant','ghi chú test','Quận 1',
      null,null,null,null,null,null,today,null) into v;
    r := r || jsonb_build_object('t','T3 nhập khách hàng (Page)','ok',true,'out',v);
  exception when others then r := r || jsonb_build_object('t','T3 nhập khách hàng (Page)','ok',false,'err',sqlerrm); end;
  execute 'reset role';
  select id into lead1 from public.leads where customer_name='[TEST] Khách A' limit 1;
  r := r || jsonb_build_object('t','T3 khách được lưu','ok',lead1 is not null,'lead_id',lead1);
  r := r || jsonb_build_object('t','T6 phân công Ads lưu đúng','ok',
        exists(select 1 from public.leads where id=lead1 and ads_owner=u_ads),'row',(select to_jsonb(l) - 'note' from public.leads l where id=lead1));

  -- ===== T12. Trùng dữ liệu: cùng số điện thoại =====
  perform set_config('request.jwt.claims', json_build_object('sub',u_page,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select to_jsonb(x) into v from public.check_page_lead_phone_duplicate('0900000001') x limit 1;
    r := r || jsonb_build_object('t','T12 phát hiện trùng SĐT','ok',v is not null,'out',v);
  exception when others then r := r || jsonb_build_object('t','T12 phát hiện trùng SĐT','ok',false,'err',sqlerrm); end;
  begin
    perform public.create_lead_secure('[TEST] Khách A lần 2','0900000001','Facebook',u_ads,u_sales2,'Implant',null,'Quận 1',
      null,null,null,null,null,null,today,null);
    r := r || jsonb_build_object('t','T12 nhập trùng trực tiếp bị chặn','ok',false,'note','đã cho tạo trùng');
  exception when others then r := r || jsonb_build_object('t','T12 nhập trùng trực tiếp bị chặn','ok',true,'err',sqlerrm); end;

  -- ===== T11. Không có nhân viên phụ trách =====
  begin
    select public.create_lead_secure('[TEST] Khách B','0900000002','Zalo',u_ads,u_sales,'Niềng răng',null,'Quận 3',
      null,null,null,null,null,null,null,null) into v;
    r := r || jsonb_build_object('t','T11 nhập khách có đủ Ads + Sales (đối chứng)','ok',true,'out',v);
  exception when others then r := r || jsonb_build_object('t','T11 nhập khách có đủ Ads + Sales (đối chứng)','ok',false,'err',sqlerrm); end;

  begin
    perform public.create_lead_secure('[TEST] Khách E','0900000005','Zalo',u_ads,null,'Niềng răng',null,'Quận 3',
      null,null,null,null,null,null,today,null);
    r := r || jsonb_build_object('t','T11 nhập khách không có Sales phụ trách bị chặn','ok',false,'note','cho phép');
  exception when others then r := r || jsonb_build_object('t','T11 nhập khách không có Sales phụ trách bị chặn','ok',true,'err',sqlerrm); end;

  begin
    perform public.create_lead_secure('[TEST] Khách F','0900000006','Zalo',null,u_sales,'Niềng răng',null,'Quận 3',
      null,null,null,null,null,null,today,null);
    r := r || jsonb_build_object('t','T11 không Ads và không phiên Live bị chặn','ok',false,'note','cho phép');
  exception when others then r := r || jsonb_build_object('t','T11 không Ads và không phiên Live bị chặn','ok',true,'err',sqlerrm); end;

  -- ===== T13. Ngày tháng: nhập lùi ngày =====
  begin
    select public.create_lead_secure('[TEST] Khách C','0900000003','TikTok',u_ads,u_sales,'Răng sứ',null,'Quận 1',
      null,null,null,null,null,null,today - 40,null) into v;
    r := r || jsonb_build_object('t','T13 nhập lùi 40 ngày','ok',true,'out',v);
  exception when others then r := r || jsonb_build_object('t','T13 nhập lùi 40 ngày','ok',null,'err',sqlerrm); end;
  begin
    perform public.create_lead_secure('[TEST] Khách D','0900000004','TikTok',u_ads,u_sales,'Răng sứ',null,'Quận 1',
      null,null,null,null,null,null,today + 5,null);
    r := r || jsonb_build_object('t','T13 nhập ngày tương lai (bản gốc không chặn ở DB)','ok',null,'note','cho phép ngày tương lai');
  exception when others then r := r || jsonb_build_object('t','T13 nhập ngày tương lai bị chặn','ok',true,'err',sqlerrm); end;
  execute 'reset role';
  select id into lead2 from public.leads where customer_name='[TEST] Khách B' limit 1;
  select id into lead3 from public.leads where customer_name='[TEST] Khách C' limit 1;

  -- ===== T2/T14. Phân quyền: Sales chỉ thấy khách của mình =====
  perform set_config('request.jwt.claims', json_build_object('sub',u_sales,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select count(*) into n from public.get_my_sales_leads() x where (to_jsonb(x)->>'id')::bigint in (lead1,lead2,lead3);
    r := r || jsonb_build_object('t','T2 Sales 1 thấy khách được giao','ok',n>=1,'count',n);
  exception when others then r := r || jsonb_build_object('t','T2 Sales 1 thấy khách được giao','ok',false,'err',sqlerrm); end;
  -- T4. Sửa thông tin: Sales cập nhật trạng thái
  begin
    perform public.update_sales_lead_status_and_clinic(lead1,'contacted','[TEST] đã gọi','Quận 1');
    r := r || jsonb_build_object('t','T4 Sales sửa trạng thái khách của mình','ok',
          true,'status',(select status from public.leads where id=lead1));
  exception when others then r := r || jsonb_build_object('t','T4 Sales sửa trạng thái khách của mình','ok',false,'err',sqlerrm); end;
  -- Doanh thu
  begin
    perform public.record_sales_revenue_with_clinic(lead1, 15000000, today, '[TEST] thu tiền', 'Quận 1');
    r := r || jsonb_build_object('t','T10 Sales ghi doanh thu','ok',true);
  exception when others then r := r || jsonb_build_object('t','T10 Sales ghi doanh thu','ok',false,'err',sqlerrm); end;
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',u_sales2,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select count(*) into n from public.get_my_sales_leads() x where (to_jsonb(x)->>'id')::bigint = lead1;
    r := r || jsonb_build_object('t','T14 Sales 2 không thấy khách của Sales 1','ok',n=0,'count',n);
  exception when others then r := r || jsonb_build_object('t','T14 Sales 2 không thấy khách của Sales 1','ok',false,'err',sqlerrm); end;
  begin
    perform public.update_sales_lead_status_and_clinic(lead1,'paid','[TEST] sửa trái phép','Quận 1');
    r := r || jsonb_build_object('t','T14 Sales 2 sửa khách người khác bị chặn','ok',false,'note','đã sửa được');
  exception when others then r := r || jsonb_build_object('t','T14 Sales 2 sửa khách người khác bị chặn','ok',true,'err',sqlerrm); end;
  begin
    select count(*) into n from public.leads;
    r := r || jsonb_build_object('t','T14 đọc thẳng bảng leads qua REST','ok',n=0,'rows_visible',n);
  exception when others then r := r || jsonb_build_object('t','T14 đọc thẳng bảng leads qua REST','ok',true,'err',sqlerrm); end;
  execute 'reset role';

  -- Tài khoản đã khóa
  perform set_config('request.jwt.claims', json_build_object('sub',u_off,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select count(*) into n from public.get_my_sales_leads();
    r := r || jsonb_build_object('t','T14 tài khoản đã khóa không lấy được dữ liệu','ok',n=0,'count',n);
  exception when others then r := r || jsonb_build_object('t','T14 tài khoản đã khóa không lấy được dữ liệu','ok',true,'err',sqlerrm); end;
  execute 'reset role';

  -- ===== T5. Xóa theo quyền =====
  perform set_config('request.jwt.claims', json_build_object('sub',u_sales,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.delete_customer_profile_admin(lead2,'[TEST] xóa trái quyền');
    r := r || jsonb_build_object('t','T5 Sales xóa hồ sơ (quyền admin) bị chặn','ok',false,'note','đã xóa được');
  exception when others then r := r || jsonb_build_object('t','T5 Sales xóa hồ sơ (quyền admin) bị chặn','ok',true,'err',sqlerrm); end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',u_page,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.delete_my_page_lead(lead2);
    r := r || jsonb_build_object('t','T5 Page xóa Data mình nhập (trong 60 phút)','ok',true);
  exception when others then r := r || jsonb_build_object('t','T5 Page xóa Data mình nhập (trong 60 phút)','ok',false,'err',sqlerrm); end;
  execute 'reset role';
  r := r || jsonb_build_object('t','T5 Data đã xóa + có audit','ok', not exists(select 1 from public.leads where id=lead2),
        'deletion_audit',(select count(*) from public.lead_deletion_audit));
  perform set_config('request.jwt.claims', json_build_object('sub',u_bgd,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.delete_customer_profile_admin(lead3,'[TEST] BGĐ xóa');
    r := r || jsonb_build_object('t','T5 BGĐ xóa hồ sơ','ok',true);
  exception when others then r := r || jsonb_build_object('t','T5 BGĐ xóa hồ sơ','ok',null,'err',sqlerrm); end;
  execute 'reset role';

  -- ===== T7. Phân công Live =====
  perform set_config('request.jwt.claims', json_build_object('sub',u_live,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select public.create_live_session_v2('[TEST] Live Quận 1', today, '19:00','21:00', array['Facebook'], '{}'::jsonb,
      'Quận 1','Implant', array[u_live], array[u_ads], '[TEST]') into v;
    sess := coalesce((v->>'id')::bigint, (v#>>'{}')::bigint);
    r := r || jsonb_build_object('t','T7 tạo phiên Live + phân Ads','ok',true,'out',v);
  exception when others then r := r || jsonb_build_object('t','T7 tạo phiên Live + phân Ads','ok',false,'err',sqlerrm); end;
  execute 'reset role';
  if sess is null then select max(id) into sess from public.live_sessions; end if;
  r := r || jsonb_build_object('t','T7 Live staff/ads lưu đúng','ok',
        exists(select 1 from public.live_session_ads where session_id=sess and ads_user=u_ads)
        and exists(select 1 from public.live_session_staff where session_id=sess and live_user=u_live),
        'ads',(select jsonb_agg(to_jsonb(a)) from public.live_session_ads a where session_id=sess),
        'staff',(select jsonb_agg(to_jsonb(s)) from public.live_session_staff s where session_id=sess));

  -- ===== Ads nộp báo cáo ngày (nguồn số liệu của Báo cáo Ads) =====
  perform set_config('request.jwt.claims', json_build_object('sub',u_ads,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.submit_my_ads_report_lines(today, '[{"page_name":"Fanpage Q1","ad_cost":500000,"conversation_count":10,"self_reported_data":3},{"page_name":"Zalo","ad_cost":200000,"conversation_count":5,"self_reported_data":2}]'::jsonb);
    r := r || jsonb_build_object('t','T6 Ads nộp báo cáo ngày','ok',true);
  exception when others then r := r || jsonb_build_object('t','T6 Ads nộp báo cáo ngày','ok',false,'err',sqlerrm); end;
  begin
    perform public.submit_my_ads_report_lines(today + 1, '[]'::jsonb);
    r := r || jsonb_build_object('t','T13 Ads nộp báo cáo ngày tương lai bị chặn','ok',false);
  exception when others then r := r || jsonb_build_object('t','T13 Ads nộp báo cáo ngày tương lai bị chặn','ok',true,'err',sqlerrm); end;
  execute 'reset role';

  -- ===== T8–T10. Báo cáo / bộ lọc / tổng hợp (báo cáo Page/Ads chạy bằng tài khoản Trực Page) =====
  perform set_config('request.jwt.claims', json_build_object('sub',u_page,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select jsonb_agg(to_jsonb(x)) into v from public.get_page_ads_report_summary('today') x;
    r := r || jsonb_build_object('t','T10 báo cáo Ads hôm nay: Data=5, hội thoại=15, Zalo Data=2','ok',
          (select sum((e->>'total_data')::int)=5 and sum((e->>'total_conversations')::int)=15 and sum((e->>'zalo_data')::int)=2 from jsonb_array_elements(coalesce(v,'[]')) e),'out',v);
  exception when others then r := r || jsonb_build_object('t','T10 báo cáo Ads hôm nay','ok',false,'err',sqlerrm); end;
  begin
    select jsonb_agg(to_jsonb(x)) into v from public.get_page_ads_report_summary('lastmonth') x;
    r := r || jsonb_build_object('t','T13 báo cáo Ads tháng trước không lẫn số hôm nay','ok',
          (select coalesce(sum((e->>'total_data')::int),0) from jsonb_array_elements(coalesce(v,'[]')) e) = 0,'out',v);
  exception when others then r := r || jsonb_build_object('t','T13 báo cáo Ads tháng trước','ok',false,'err',sqlerrm); end;
  begin
    select jsonb_agg(to_jsonb(x)) into v from public.get_page_live_service_report(today - 60, today) x;
    r := r || jsonb_build_object('t','T9 báo cáo dịch vụ Live','ok',true,'out',v);
  exception when others then r := r || jsonb_build_object('t','T9 báo cáo dịch vụ Live','ok',null,'err',sqlerrm); end;
  begin
    select jsonb_agg(to_jsonb(x)) into v from public.get_management_employee_performance_detail_range(today - 60, today) x;
    r := r || jsonb_build_object('t','T9 báo cáo theo nhân viên (Page – phải bị chặn)','ok',false,'rows',jsonb_array_length(coalesce(v,'[]')),'out',v);
  exception when others then r := r || jsonb_build_object('t','T9 báo cáo theo nhân viên (Page – phải bị chặn)','ok',true,'err',sqlerrm); end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',u_bgd,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select jsonb_agg(to_jsonb(x)) into v from public.get_management_employee_performance_detail_range(today - 60, today) x;
    r := r || jsonb_build_object('t','T9 báo cáo theo nhân viên (BGĐ)','ok',true,'rows',jsonb_array_length(coalesce(v,'[]')),'out',v);
  exception when others then r := r || jsonb_build_object('t','T9 báo cáo theo nhân viên (BGĐ)','ok',false,'err',sqlerrm); end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',u_page,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select jsonb_agg(to_jsonb(x)) into v from public.get_page_data_chart_summary(today - 60, today, null) x;
    r := r || jsonb_build_object('t','T8 bộ lọc biểu đồ Data theo khoảng ngày','ok',true,'out',v);
  exception when others then r := r || jsonb_build_object('t','T8 bộ lọc biểu đồ Data theo khoảng ngày','ok',null,'err',sqlerrm); end;
  begin
    select jsonb_agg(to_jsonb(x)) into v from public.get_page_data_chart_summary(today - 60, today, 'TikTok') x;
    r := r || jsonb_build_object('t','T8 bộ lọc theo nguồn TikTok','ok',true,'out',v);
  exception when others then r := r || jsonb_build_object('t','T8 bộ lọc theo nguồn TikTok','ok',null,'err',sqlerrm); end;
  execute 'reset role';

  -- Page không được xem báo cáo quản lý
  perform set_config('request.jwt.claims', json_build_object('sub',u_tele,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select jsonb_agg(to_jsonb(x)) into v from public.get_management_employee_performance_detail_range(today - 60, today) x;
    r := r || jsonb_build_object('t','T14 Telesale xem báo cáo quản lý bị chặn','ok',v is null,'out',v);
  exception when others then r := r || jsonb_build_object('t','T14 Telesale xem báo cáo quản lý bị chặn','ok',true,'err',sqlerrm); end;
  execute 'reset role';

  -- Người chưa đăng nhập (anon)
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  begin
    select count(*) into n from public.get_my_sales_leads();
    r := r || jsonb_build_object('t','T14 khách vãng lai (anon) gọi RPC','ok',n=0,'count',n);
  exception when others then r := r || jsonb_build_object('t','T14 khách vãng lai (anon) gọi RPC','ok',true,'err',sqlerrm); end;
  execute 'reset role';

  raise exception 'TEST_RESULT:%', r::text;
end
$test$;
