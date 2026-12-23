-- Flow Marketing Order: Ads tạo -> Content/Media nhận & nộp -> Quản lý duyệt -> BGĐ duyệt. Tự rollback.
do $o$
declare r jsonb:='[]'::jsonb; v_id bigint; v record; n int;
 u_ads uuid:=gen_random_uuid(); u_ct uuid:=gen_random_uuid(); u_md uuid:=gen_random_uuid(); u_mg uuid:=gen_random_uuid(); u_bgd uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,aud,role,email_confirmed_at) select x,'o'||left(x::text,8)||'@test.invalid','authenticated','authenticated',now() from unnest(array[u_ads,u_ct,u_md,u_mg,u_bgd]) x;
 insert into public.profiles(id,full_name,role,department,department_id,active,must_set_password) values
 (u_ads,'[TEST] Ads','ads','Chạy Ads',3,true,false),(u_ct,'[TEST] Content','content','Content',6,true,false),(u_md,'[TEST] Media','media','Media',7,true,false),
 (u_mg,'[TEST] Quản lý','manager','Quản lý',2,true,false),(u_bgd,'[TEST] BGĐ','bgd','BGĐ',1,true,false);
 -- helper: chạy như user
 perform set_config('request.jwt.claims',json_build_object('sub',u_ads,'role','authenticated')::text,true); execute 'set local role authenticated';
 v_id:=public.create_marketing_order('[TEST] Video Implant','mô tả',u_ct,u_md,now()+interval '2 day','normal','advertising');
 r:=r||jsonb_build_object('t','Ads tạo Order','ok',v_id is not null);
 begin perform public.submit_marketing_order(v_id,null,'x'); r:=r||jsonb_build_object('t','Ads nộp thay Content bị chặn','ok',false);
 exception when others then r:=r||jsonb_build_object('t','Ads nộp thay Content bị chặn','ok',true,'err',sqlerrm); end;
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u_ct,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform public.submit_marketing_order(v_id,null,'kịch bản'); r:=r||jsonb_build_object('t','Content nộp khi chưa nhận bị chặn','ok',false);
 exception when others then r:=r||jsonb_build_object('t','Content nộp khi chưa nhận bị chặn','ok',sqlerrm='acknowledgement_required','err',sqlerrm); end;
 perform public.acknowledge_marketing_order(v_id);
 begin perform public.submit_marketing_order(v_id,null,'Kịch bản: https://docs.google.com/document/d/test'); r:=r||jsonb_build_object('t','Content nhận + nộp','ok',true);
 exception when others then r:=r||jsonb_build_object('t','Content nhận + nộp','ok',false,'err',sqlerrm); end;
 select count(*) into n from public.get_my_content_media_handover_notifications(); 
 execute 'reset role';
 perform set_config('request.jwt.claims',json_build_object('sub',u_md,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin select count(*) into n from public.get_my_content_media_handover_notifications(); r:=r||jsonb_build_object('t','Media nhận thông báo bàn giao Content (lỗi đã sửa)','ok',n=1,'n',n);
 exception when others then r:=r||jsonb_build_object('t','Media nhận thông báo bàn giao Content','ok',false,'err',sqlerrm); end;
 perform public.acknowledge_marketing_order(v_id);
 begin perform public.submit_marketing_order(v_id,'https://example.com/x',null); r:=r||jsonb_build_object('t','Media nộp link ngoài Google Drive bị chặn','ok',false);
 exception when others then r:=r||jsonb_build_object('t','Media nộp link ngoài Google Drive bị chặn','ok',true,'err',sqlerrm); end;
 begin perform public.submit_marketing_order(v_id,'https://drive.google.com/file/d/test',null); r:=r||jsonb_build_object('t','Media nộp sản phẩm','ok',true);
 exception when others then r:=r||jsonb_build_object('t','Media nộp sản phẩm','ok',false,'err',sqlerrm); end;
 execute 'reset role';
 select status into v from public.marketing_orders where id=v_id; r:=r||jsonb_build_object('t','Order chuyển chờ Quản lý duyệt','ok',v.status::text='manager_review','status',v.status);
 perform set_config('request.jwt.claims',json_build_object('sub',u_bgd,'role','authenticated')::text,true); execute 'set local role authenticated';
 begin perform public.review_marketing_order_v2(v_id,'approve',null,null); r:=r||jsonb_build_object('t','BGĐ duyệt vượt cấp khi đang chờ Quản lý','note','được phép','ok',null);
 exception when others then r:=r||jsonb_build_object('t','BGĐ duyệt vượt cấp khi đang chờ Quản lý','ok',true,'err',sqlerrm); end;
 execute 'reset role';
 select status into v from public.marketing_orders where id=v_id;
 if v.status::text='manager_review' then
  perform set_config('request.jwt.claims',json_build_object('sub',u_mg,'role','authenticated')::text,true); execute 'set local role authenticated';
  begin perform public.review_marketing_order_v2(v_id,'revision',null,null); r:=r||jsonb_build_object('t','Trả sửa không ghi chú bị chặn','ok',false);
  exception when others then r:=r||jsonb_build_object('t','Trả sửa không ghi chú bị chặn','ok',true,'err',sqlerrm); end;
  begin perform public.review_marketing_order_v2(v_id,'approve',null,null); r:=r||jsonb_build_object('t','Quản lý duyệt','ok',true);
  exception when others then r:=r||jsonb_build_object('t','Quản lý duyệt','ok',false,'err',sqlerrm); end;
  execute 'reset role';
  perform set_config('request.jwt.claims',json_build_object('sub',u_bgd,'role','authenticated')::text,true); execute 'set local role authenticated';
  begin perform public.review_marketing_order_v2(v_id,'approve',null,null); r:=r||jsonb_build_object('t','BGĐ duyệt cuối','ok',true);
  exception when others then r:=r||jsonb_build_object('t','BGĐ duyệt cuối','ok',false,'err',sqlerrm); end;
  execute 'reset role';
 end if;
 select status into v from public.marketing_orders where id=v_id; r:=r||jsonb_build_object('t','Order hoàn thành','ok',v.status::text='completed','status',v.status);
 raise exception 'TEST_RESULT:%', r::text;
end $o$;
