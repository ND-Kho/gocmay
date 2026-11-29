# Triển khai Góc Máy trên Render và Supabase

## Chuẩn bị Supabase

1. Dùng Supabase của Góc Máy với dữ liệu demo. Đối chiếu bảng `app.schema_migrations`. Với database đã được duyệt cập nhật, đặt `MIGRATION_DATABASE_URL` trong `.env` trên máy rồi chạy `npm ci` và `npm run db:migrate`. Bản này cần migration `010_customer_reputation`. Chỉ chạy `npm run db:seed` khi cần catalogue mẫu. Tạo hoặc dùng lại login riêng kế thừa `gocmay_api` cho backend.
2. Sau migration `007_order_returns`, chạy nội dung [schedule_order_completion.sql](../database/cloud/schedule_order_completion.sql) trong Supabase SQL Editor. Trong **Integrations → Cron**, kiểm tra có một job `goc-may-complete-due-orders` chạy vào đầu mỗi giờ. Chạy lại file SQL sẽ cập nhật cùng job.
3. Nếu chạy localhost trên cùng database đã bật Cron, đặt `ORDER_COMPLETION_MODE=cron` trong `.env` của bản mã này và khởi động lại. Tắt tiến trình cũ nếu vẫn chạy worker trên cùng database. Các môi trường localhost dùng database riêng có thể giữ mặc định `worker`.

## Tạo Render Web Service

Đưa nội dung thư mục trong ZIP vào gốc repository GitHub của Góc Máy. Từ Render, chọn **New → Blueprint** và chọn repository. `render.yaml` cấu hình Node 24, gói Free ở Singapore, build React và Express, rồi dùng `/api/ready` làm health check. Nếu tạo Web Service thủ công, dùng các giá trị trong file YAML.

| Biến Render cần nhập | Giá trị |
| --- | --- |
| `DATABASE_URL` | URL Session pooler của Supabase, cổng 5432, với username `<login>.<project-ref>` của login backend. Lấy host từ nút **Connect** và mã hóa URL cho ký tự đặc biệt trong mật khẩu. |
| `DATABASE_CA_BASE64` | Chứng chỉ CA dùng cho kết nối Supabase đã mã hóa Base64. Trên PowerShell dùng `[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path ./supabase-ca.crt).Path))`. |
| `SUPABASE_URL`, `VITE_SUPABASE_URL` | Cùng một Project URL HTTPS của Supabase. |
| `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Cùng một publishable key của dự án. |

Render cấp `PORT` và `RENDER_EXTERNAL_URL`. Express dùng URL đó làm origin. Đặt `CLIENT_ORIGIN` nếu dùng domain riêng. Giữ `VITE_API_BASE_URL` trống để giao diện gọi API cùng URL. Nhập thông tin kết nối database trực tiếp ở Render. Giữ URL của tài khoản migration trong `.env` riêng trên máy.

Sau khi có URL HTTPS, mở **Supabase → Authentication → URL Configuration**. Thêm URL Render vào **Redirect URLs** và đặt làm **Site URL** nếu đây là địa chỉ chính. Giữ URL localhost trong danh sách nếu vẫn dùng chung Auth cho demo local.

## Nghiệm thu trên URL cloud

1. Kiểm tra trang chủ, ảnh và catalogue. `GET /api/health` phải trả 200 với `mode: live` và `authEnabled: true`. `GET /api/ready` phải trả 200 với `status: ready`.
2. Thử đăng nhập, F5 giữ phiên, đăng xuất và kiểm tra khách bị từ chối vào API quản trị. Kiểm tra xác nhận email chuyển về đúng URL nếu Supabase bật xác nhận email. Đối chiếu rate limit từ hai kết nối Internet khác nhau để xác nhận Render chuyển tiếp IP khách đúng với cấu hình một proxy của ứng dụng.
3. Đặt đơn COD thử và đi đến giao thành công. Chuẩn bị ba đơn demo gồm một đơn đã qua hạn, một đơn chưa đến hạn và một đơn đã qua hạn nhưng đang xử lý trả hàng. Để Render ngủ trước giờ chạy. Kiểm tra **Cron → Run history** và lịch sử trạng thái. Chỉ đơn thứ nhất được chuyển sang **Hoàn tất** đúng một lần. Chạy lại ở lượt sau để kiểm tra lịch sử không bị ghi trùng.

Nếu cần quay lại lịch cục bộ, gỡ lịch cloud bằng `SELECT cron.unschedule('goc-may-complete-due-orders');` rồi bật `ORDER_COMPLETION_MODE=worker` trên tiến trình sẽ chịu trách nhiệm.

Tài liệu nền tảng

- [Render Blueprint](https://render.com/docs/blueprint-spec) · [Render Health Checks](https://render.com/docs/health-checks)
- [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) · [Kết nối Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Auth Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
