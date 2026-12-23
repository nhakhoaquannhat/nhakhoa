-- ĐO DUNG LƯỢNG PHẢN HỒI RPC VỚI KHỐI LƯỢNG DỮ LIỆU GIẢ CỠ HỆ THỐNG QUẢNG NINH (~6.000 khách)
-- Tự hủy: cuối khối RAISE EXCEPTION -> rollback toàn bộ. Kết quả trong 'TEST_RESULT:<json>'.
do $m$
declare
  r jsonb := '[]'::jsonb; v jsonb; t0 timestamptz; i int;
  u_page uuid := gen_random_uuid(); u_bgd uuid := gen_random_uuid(); u_tele uuid := gen_random_uuid();
  ads uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  sales uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  n_leads int := 6000;
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;

begin
  insert into auth.users (id, email, aud, role, email_confirmed_at)
  select id, 'm'||left(id::text,8)||'@test.invalid','authenticated','authenticated',now()
  from unnest(array[u_page,u_bgd,u_tele] || ads || sales) id;
  insert into public.profiles (id, full_name, role, department, department_id, active, must_set_password)
  values (u_page,'[TEST] Page','page','Trực Page',4,true,false),(u_bgd,'[TEST] BGĐ','bgd','BGĐ',1,true,false),
         (u_tele,'[TEST] Tele','telesale','Telesale',9,true,false);
  insert into public.profiles (id, full_name, role, department, department_id, active, must_set_password)
  select a, '[TEST] Ads '||o, 'ads','Chạy Ads',3,true,false from unnest(ads) with ordinality x(a,o);
  insert into public.profiles (id, full_name, role, department, department_id, active, must_set_password)
  select s, '[TEST] Sales '||o, 'sales','Chuyển đổi',5,true,false from unnest(sales) with ordinality x(s,o);

  perform set_config('request.jwt.claims', json_build_object('sub',u_page,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  t0 := clock_timestamp();
  for i in 1..n_leads loop
    perform public.create_lead_secure('[TEST] KH '||i, '09'||lpad(i::text,8,'0'),
      (array['Facebook','Zalo','TikTok'])[1+i%3], ads[1+i%3], sales[1+i%6],
      (array['Implant','Răng sứ','Niềng răng','Trám răng'])[1+i%4], 'ghi chú mẫu '||i, (array['Quận 1','Quận 3'])[1+i%2],
      null,null,null,null,null,null, today - (i % 180), null);
  end loop;
  execute 'reset role';
  r := r || jsonb_build_object('step','seed','leads',n_leads,'ms',round(extract(epoch from clock_timestamp()-t0)*1000));

  -- Hàm đo: chạy RPC dưới danh nghĩa user, đo số dòng + byte JSON (xấp xỉ payload PostgREST)
  -- Sales 1
  perform set_config('request.jwt.claims', json_build_object('sub',sales[1],'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_my_sales_leads() x;
    r := r || jsonb_build_object('rpc','get_my_sales_leads','as','Sales (1/6 khách)','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_my_sales_leads','err',sqlerrm); end;
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_my_sales_priority_appointments() x;
    r := r || jsonb_build_object('rpc','get_my_sales_priority_appointments','as','Sales','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_my_sales_priority_appointments','err',sqlerrm); end;
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_my_workspace_notifications() x;
    r := r || jsonb_build_object('rpc','get_my_workspace_notifications','as','Sales (poll 60s)','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_my_workspace_notifications','err',sqlerrm); end;
  execute 'reset role';

  -- BGĐ
  perform set_config('request.jwt.claims', json_build_object('sub',u_bgd,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_my_sales_leads() x;
    r := r || jsonb_build_object('rpc','get_my_sales_leads','as','BGĐ (toàn hệ thống)','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_my_sales_leads','err',sqlerrm); end;
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_business_catalog() x;
    r := r || jsonb_build_object('rpc','get_business_catalog','as','BGĐ (gọi 17 chỗ)','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_business_catalog','err',sqlerrm); end;
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_management_employee_performance_detail_range(today-30, today) x;
    r := r || jsonb_build_object('rpc','get_management_employee_performance_detail_range','as','BGĐ 30 ngày','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_management_employee_performance_detail_range','err',sqlerrm); end;
  begin
    t0 := clock_timestamp(); select to_jsonb(x) into v from public.get_management_department_reconciliation(today-30, today, 'SALES') x;
    r := r || jsonb_build_object('rpc','get_management_department_reconciliation','as','BGĐ 30 ngày','bytes',octet_length(coalesce(v,'null')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_management_department_reconciliation','err',sqlerrm); end;
  execute 'reset role';

  -- Trực Page
  perform set_config('request.jwt.claims', json_build_object('sub',u_page,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_my_page_leads(null) x;
    r := r || jsonb_build_object('rpc','get_my_page_leads(null)','as','Trực Page (mọi ngày)','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_my_page_leads(null)','err',sqlerrm); end;
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_my_page_leads(today) x;
    r := r || jsonb_build_object('rpc','get_my_page_leads(today)','as','Trực Page (1 ngày)','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_my_page_leads(today)','err',sqlerrm); end;
  begin
    t0 := clock_timestamp(); select jsonb_agg(to_jsonb(x)) into v from public.get_page_data_chart_summary(today-30, today, null) x;
    r := r || jsonb_build_object('rpc','get_page_data_chart_summary','as','Trực Page 30 ngày','rows',jsonb_array_length(coalesce(v,'[]')),'bytes',octet_length(coalesce(v,'[]')::text),'ms',round(extract(epoch from clock_timestamp()-t0)*1000));
  exception when others then r := r || jsonb_build_object('rpc','get_page_data_chart_summary','err',sqlerrm); end;
  execute 'reset role';

  raise exception 'TEST_RESULT:%', r::text;
end
$m$;
