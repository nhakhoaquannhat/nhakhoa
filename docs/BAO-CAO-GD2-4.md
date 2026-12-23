# Báo cáo Giai đoạn 2–4: Dựng hệ thống, kiểm thử, đo Egress (23/12/2026)

## 1. Đã triển khai

| Hạng mục | Kết quả |
|---|---|
| Website | https://nhakhoa-khaki.vercel.app – deploy tự động từ `nhakhoaquannhat/nhakhoa` nhánh `main` |
| Supabase đích `whncltdvycstuvdfdjyf` | 44 bảng, 242 hàm, 12 trigger, 37 policy, 90 index, 231 ràng buộc |
| Đối chiếu với gốc | Mã băm định nghĩa hàm, policy, index, ràng buộc **trùng khớp 100%** với `slbrburqofeoflvsztws`. Khác biệt duy nhất: bật RLS `department_work_schedules` (đã duyệt). |
| Edge Functions | admin-create-user, admin-delete-user, admin-send-account-link, admin-update-user-identity, complete-password-setup |
| Auth | Site URL + redirect = nhakhoa-khaki.vercel.app |
| Dữ liệu cấu hình | 11 bộ phận, 97 quyền, 295 + 771 quyền mặc định, 37 danh mục, KPI, lịch, quy tắc phân bổ Live |
| Thay đổi cấu hình riêng Q1–Q3 | Tắt 7 cơ sở + 6 kênh Live Quảng Ninh; bật "Quận 1", "Quận 3" (ở gốc đang tắt) |
| Tài khoản | admin@nhakhoa.vn – BGĐ |

## 2. Kiểm thử nghiệp vụ (DB đích, dữ liệu giả, tự rollback – không để lại dữ liệu)

Tệp: `supabase/tests/business_rollback_tests.sql`

| # | Hạng mục | Kết quả |
|---|---|---|
| 1 | Đăng nhập/đăng xuất | Chưa kiểm thử tự động (cần mật khẩu thật). Màn hình đăng nhập chạy, kết nối đúng Supabase đích. |
| 2 | Phân quyền | ĐẠT – Sales thấy khách được giao; Page/Telesale bị chặn báo cáo quản lý; anon bị từ chối |
| 3 | Nhập khách hàng | ĐẠT |
| 4 | Sửa thông tin | ĐẠT – Sales sửa khách của mình; sửa khách người khác bị chặn (`not_allowed`) |
| 5 | Xóa theo quyền | ĐẠT phần chặn (Sales xóa hồ sơ → `permission_denied`), BGĐ xóa được. **LỖI CÓ SẴN Ở GỐC**: Trực Page xóa Data trong 60 phút bị lỗi khóa ngoại `lead_data_events_lead_id_fkey` |
| 6 | Phân công Ads | ĐẠT – ads_owner lưu đúng; Ads nộp báo cáo ngày |
| 7 | Phân công Live | ĐẠT – tạo phiên, staff và Ads lưu đúng |
| 8 | Bộ lọc | ĐẠT – lọc khoảng ngày, lọc nguồn |
| 9 | Báo cáo | ĐẠT – báo cáo Ads, dịch vụ Live, theo nhân viên |
| 10 | Phép tính tổng hợp | ĐẠT – Ads nộp FB 10 hội thoại/3 Data + Zalo 5/2 → báo cáo đúng Data=5, hội thoại=15, Zalo Data=2; doanh thu 15.000.000 xuất hiện ở báo cáo nhân viên |
| 11 | Không có nhân viên phụ trách | ĐẠT – thiếu Sales → `invalid_sales_owner`; thiếu cả Ads và phiên Live → `invalid_ads_assignment` (quy tắc gốc) |
| 12 | Dữ liệu trùng | ĐẠT – phát hiện trùng SĐT; tạo trùng bị chặn `duplicate_phone` |
| 13 | Ngày tháng | ĐẠT – nhập lùi ngày; báo cáo Ads ngày tương lai bị chặn; báo cáo tháng trước không lẫn hôm nay. **Ghi nhận**: nhập Data với ngày tương lai không bị chặn ở DB (giống gốc) |
| 14 | Không có quyền | ĐẠT – tài khoản khóa, Sales khác, Telesale, anon đều bị chặn; đọc thẳng bảng `leads` trả 0 dòng |
| 15 | Responsive | ĐẠT – so DOM/style/nội dung 9 vai trò ở 1440px và 375px giữa gốc và bản mới: **trùng khớp hoàn toàn** |

Ghi chú: hành vi nghiệp vụ trùng với gốc vì mã SQL giống hệt (đã so mã băm); không chạy lặp lại trên hệ thống gốc để tránh ghi dữ liệu vào sản xuất.

## 3. Đo Egress (trước tối ưu)

Tệp: `supabase/tests/egress_measure_rollback.sql` – tạo 6.000 khách giả (≈ quy mô Quảng Ninh), 3 Ads, 6 Sales, đo JSON trả về.

| RPC | Người gọi | Dòng | Dung lượng | Tần suất trong code |
|---|---|---|---|---|
| `get_my_page_leads(null)` | Trực Page | 6.000 | **1,88 MB** | mỗi lần mở màn hình Page (không phân trang, lấy mọi ngày) |
| `get_my_page_leads(ngày)` | Trực Page | 33 | 10 KB | – |
| `get_my_sales_leads()` | 1 Sales (1/6 khách) | 1.000 | **306 KB** | **mỗi 60 giây** + mỗi lần quay lại tab (focus) |
| `get_my_workspace_notifications()` | mọi người | 67 | 15 KB | mỗi 60 giây |
| báo cáo nhân viên 30 ngày | BGĐ | 9 | 2 KB | khi mở |
| biểu đồ Data 30 ngày | Page | 4 | 0,5 KB | khi mở |

Ước tính 1 ngày làm việc 8 giờ (tab mở liên tục):
- 1 Sales: 480 lần × 306 KB ≈ **147 MB/ngày**; 6 Sales ≈ **0,9 GB/ngày ≈ 26 GB/tháng** (gói Free: 5 GB, Pro: 250 GB). Tăng tuyến tính theo số khách vì không phân trang.
- Thông báo: 480 × 15 KB ≈ 7 MB/người/ngày.
- Realtime `marketing_orders` không lọc + tải lại khi focus/visibility: mỗi thay đổi Order khiến mọi người đang mở tải lại toàn bộ danh sách.

Báo cáo tổng hợp (Ads, Live, nhân viên, biểu đồ) đã tính ở PostgreSQL và trả rất nhỏ – không cần tối ưu.

## 4. Đề xuất tối ưu (giữ nguyên giao diện và nghiệp vụ – cần duyệt)

1. **Sales list chỉ tải phần thay đổi**: thay polling 60s tải lại cả danh sách bằng RPC `get_my_sales_leads_changed_since(ts)` trả các dòng đổi sau mốc; frontend gộp vào state. Kỳ vọng ~306 KB → vài KB mỗi lượt.
2. **Trực Page**: chỉ tải theo ngày đang xem / phân trang server cho `get_my_page_leads(null)`.
3. **Bỏ tải lại khi focus** nếu lần tải gần nhất < 60s.
4. **Realtime Order**: lọc theo người liên quan, debounce 2–3s.
5. **Thông báo**: RPC trả chỉ thông báo mới sau mốc.
6. **Danh mục** (`get_business_catalog` gọi ở 17 chỗ): cache dùng chung, chỉ làm mới qua realtime.

Sau khi áp dụng sẽ đo lại bằng cùng kịch bản để so sánh trước/sau.

## 5. Lỗi có sẵn ở hệ thống gốc (chưa sửa – chờ quyết định)

1. Trực Page không xóa được Data trong 60 phút (khóa ngoại `private.lead_data_events`). Sửa: hàm `delete_my_page_lead` lưu snapshot và xóa sự kiện tương ứng như `delete_customer_profile_admin`.
2. Frontend đọc bảng `page_leads` không tồn tại (màn hình lọc ngày dùng mặc định 365 ngày).
3. Nhập Data với ngày tương lai không bị chặn ở DB.

## 6. Đính chính số đo Egress (đối chiếu số liệu thật Quảng Ninh, 16/09–23/12/2026)

Ước tính ở mục 3 **quá cao**. Kịch bản giả giao 1.000 khách đang chăm sóc cho mỗi Sales; thực tế QN (5.926 khách) chỉ có 1 Sales giữ ~200 khách, Sales khác ~11 khách vì khách xử lý xong không còn trong danh sách.
Số lượt gọi thật (pg_stat_statements, 98 ngày): `get_my_sales_leads` 25.044 lượt (~256/ngày cho cả hệ thống, không phải 2.880), `get_my_workspace_notifications` 175.166 lượt (~1.800/ngày).
Ước lượng lại: danh sách Sales ≈ 0,5 GB / 3 tháng. Không cần tối ưu gấp; chỉ đáng theo dõi thông báo (gọi nhiều nhất) và danh sách Trực Page (tải cả ~4.800 dòng mỗi lần mở).
