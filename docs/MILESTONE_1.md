# Mốc 1 — catalogue và nền tảng xác thực

Ngày thực hiện: 02–03/11/2026. Mốc này hiện thực hóa bước đầu của bản thiết kế v1; không phải toàn bộ website hoàn thành.

## Phạm vi đã triển khai

React catalogue responsive; Express API; migration 11 bảng; seed 40 sản phẩm; API kiểm tra token, vai trò và trạng thái tài khoản; tích hợp client Supabase Auth chờ cấu hình thật.

Tên làm việc: Góc Máy. Các hình sản phẩm là SVG tự xây, mã nằm ở `src/components/ProductArt.tsx`. Tên mẫu, giá, thông số và số lượng đều là dữ liệu minh họa, không lấy từ danh mục thương mại thật.

## Điều chỉnh kỹ thuật so với bản thiết kế logic

- `categories.sort_order` để giữ thứ tự hiển thị nhất quán.
- `products.attributes` lưu màu minh họa và thông số hiển thị; không thay thế cột giá hoặc tồn kho.
- `app.search_key(text)` chuẩn hóa tìm kiếm tiếng Việt có/không dấu.
- RLS được bật cho các bảng; role `gocmay_api` chỉ có SELECT và chính sách đọc tương ứng cho 4 bảng mốc 1. API vẫn phải kiểm tra quyền từng người, vì chính sách backend này không tự phân biệt khách hàng A/B.
- Tài khoản trình duyệt không có quyền trực tiếp trên schema `app`; phần Auth nằm trong schema do Supabase quản lý.
- Các bảng cho đơn, đánh giá, lượt xem chưa có API nghiệp vụ. Chỉ có ràng buộc dữ liệu chưa đủ chứng minh chống bán vượt tồn, điều kiện đã mua hoặc chống lặp lượt xem.

## Kiểm chứng tự động

Các bài kiểm thử trong `server/app.test.ts` chạy với PGlite và Express. Chúng kiểm tra catalogue, lọc/tìm kiếm/phân trang, dữ liệu đầu vào không hợp lệ, SQL injection ở trường tìm kiếm, quyền khách/admin, khóa tài khoản, quyền DB, trigger không cho metadata nâng quyền, ràng buộc dữ liệu và seed chạy lại.

Nhà cung cấp danh tính được thay bằng hàm xác minh cố định trong test. Đây là kiểm thử middleware phân quyền và truy vấn thật trên PostgreSQL nhúng, không phải kiểm thử kết nối Supabase cloud. Kết quả chính xác xem log `npm test` của commit được bàn giao.

Kiểm tra giao diện bằng trình duyệt: tìm kiếm không dấu, sắp xếp giá, khoảng giá không có kết quả, chi tiết sản phẩm và bộ lọc ở chiều rộng 390px. Bản trên Sites chạy catalogue bằng dữ liệu mẫu; Express API được kiểm tra riêng ở môi trường phát triển và trong bộ test.

## Điều kiện còn thiếu để nghiệm thu đăng nhập thật

Dự án Supabase đã kết nối, migration/seed chạy trên DB thật, login DB riêng cho API, cấu hình frontend/backend, xác nhận email và hai tài khoản kiểm thử khách/admin. Chưa thu thập mật khẩu hoặc secret của người dùng trong cuộc trò chuyện.

## Phần chưa nghiệm thu

API đặt hàng/tồn kho, CRUD quản trị, đánh giá sau mua, lịch sử xem, gợi ý cá nhân và triển khai Express cloud thuộc các mốc sau. Không ghi các chức năng đó là đã hoàn tất trong báo cáo.
