# THEODOIDATA – Nha khoa Quận 1 – Quận 3

Bản nhân bản độc lập của hệ thống THEODOIDATA (Quảng Ninh). Giao diện và nghiệp vụ giữ nguyên mã gốc;
chỉ khác cấu hình và dữ liệu.

| Thành phần | Địa chỉ |
|---|---|
| Website | https://nhakhoa-khaki.vercel.app |
| Mã nguồn | https://github.com/nhakhoaquannhat/nhakhoa (nhánh `main`, Vercel tự deploy khi push) |
| Supabase | `whncltdvycstuvdfdjyf` (tổ chức nhakhoaquannhat) |

Hệ thống **không** kết nối, đọc hay ghi vào Supabase của Quảng Ninh (`slbrburqofeoflvsztws`).

## Cấu trúc

```
src/                    Giao diện React (App.tsx là mã gốc, không viết lại)
src/supabase.ts         Kết nối Supabase – đọc VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY
supabase/migrations/    Toàn bộ database: bảng, hàm, trigger, RLS, quyền (chạy theo thứ tự tên file)
supabase/seed/          Dữ liệu cấu hình: bộ phận, quyền, danh mục, KPI, lịch
supabase/functions/     5 Edge Functions quản lý tài khoản
supabase/tests/         Kiểm thử nghiệp vụ – tự rollback, không để lại dữ liệu
tools/                  Script sinh migration/seed từ bản gốc, đọc kết quả test
docs/                   Báo cáo kiểm thử và đo Egress
```

## Quản trị hằng ngày

- **Tạo nhân viên, bộ phận, chức vụ, phân quyền**: đăng nhập tài khoản BGĐ → màn hình quản trị nhân sự / phân quyền (giống bản gốc). Không cần vào Supabase.
- **Cơ sở / kênh Live / dịch vụ / nguồn**: màn hình quản trị danh mục. Mục Quảng Ninh đã được tắt (không xóa), bật lại được.
- **Quên mật khẩu**: dùng nút gửi link tài khoản trong màn hình nhân sự.
- **Admin đầu tiên**: admin@nhakhoa.vn (BGĐ). Nếu mất toàn bộ tài khoản BGĐ: tạo user ở Supabase → Authentication → Add user, rồi thêm dòng `profiles` với `department_id = 1`, `role = 'bgd'`.

## Phát triển

```powershell
npm install
npm run dev
```

Biến môi trường (xem `.env.example`). Chỉ dùng **publishable key**; không bao giờ đưa service role key vào frontend.

## Thay đổi database

1. Thêm file mới vào `supabase/migrations/` (tên bắt đầu bằng thời gian, ví dụ `20270101000000_ten.sql`).
2. Chạy trên Supabase (SQL Editor hoặc `supabase db push`).
3. Chạy lại kiểm thử:
   `supabase/tests/business_rollback_tests.sql`, `order_flow_rollback.sql` – mọi dòng phải PASS.

## Khác biệt so với bản gốc (đã được duyệt)

1. Bật RLS cho `department_work_schedules` (bản gốc để mở).
2. Sửa lỗi Trực Page không xóa được Data trong 60 phút (lỗi khóa ngoại) – có lưu vết `lead_deletion_audit`.
3. Sửa lỗi Content/Media không nhận được thông báo bàn giao (lỗi SQL `ORDER BY` trong `UNION`).
4. Bỏ phần AppDeploy (overlay, backend mẫu); deploy trên Vercel.

## Lỗi còn giữ nguyên như bản gốc

- Giao diện đọc bảng `page_leads` không tồn tại → bộ lọc ngày dùng mặc định 365 ngày.
- Nhập Data với ngày tương lai không bị chặn ở database.
