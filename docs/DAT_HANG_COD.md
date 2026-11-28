# Cập nhật đặt hàng COD — phí giao hàng cố định 30.000đ

Áp dụng sau bản giỏ hàng (migration 003). Chạy trên localhost của bạn.

## Cài đặt

1. Sao lưu thư mục source đang dùng. Dừng `npm run dev` bằng Ctrl+C.
2. Giải nén bản cập nhật và chép các thư mục/file vào thư mục có `package.json`, chấp nhận thay thế. Giữ nguyên `.env` và chứng chỉ đang dùng.
3. Chạy `npm run db:migrate`. Cần thấy `Migration 004_orders applied.` (hoặc đã áp dụng nếu chạy lại).
4. Chạy `npm run dev`. Không cần seed lại hoặc cài dependency mới.

## Kiểm tra trên máy bạn

- Khách: thêm 1 sản phẩm còn hàng → giỏ → nhập tên, điện thoại, địa chỉ → xác nhận đặt hàng. Tổng = tiền hàng + 30.000đ, phương thức COD.
- Sau thành công: xem chi tiết đơn, F5 rồi mở “Đơn hàng của tôi”. Giỏ đã bỏ các dòng vừa mua, tồn giảm tương ứng.
- Admin: mở quản lý đơn, xác nhận → đang giao → hoàn tất. Đơn hoàn tất không được hủy trong bản này.
- Thử một đơn khác: hủy khi chờ xác nhận hoặc đã xác nhận, nhập lý do. Tồn tăng lại đúng số lượng của đơn; tải lại không tăng thêm.
- Dùng tài khoản khách khác: không được thấy đơn của tài khoản trước.
- Thử đổi giá hoặc tồn từ admin sau khi khách đã tải giỏ: yêu cầu đặt từ giỏ cũ phải bị từ chối; tải lại giỏ, kiểm tra giá rồi đặt lại.

## Quy tắc

Backend lấy giá từ database, kiểm tra phiên bản từng dòng giỏ, trạng thái sản phẩm/danh mục và tồn kho. Một giao dịch tạo đơn, lưu tên/SKU/giá tại thời điểm mua, trừ tồn, ghi nhật ký và xóa dòng giỏ. Lỗi giữa chừng sẽ hoàn tác toàn bộ.

Mỗi lần mở form có mã yêu cầu chống trùng. Khi chưa chắc yêu cầu đã thành công do mất mạng, thử lại cùng nội dung hoặc xem “Đơn hàng của tôi” trước khi tạo yêu cầu mới. Chưa có thanh toán online, email thông báo, hoàn trả hàng hay khách tự hủy đơn.

API khách chỉ đọc đơn thuộc tài khoản đã xác thực. Chuyển trạng thái cần quyền admin. SQL functions chỉ dành cho backend `gocmay_api`; browser không gọi trực tiếp được.

Kiểm tra tự động dùng PostgreSQL nhúng PGlite và mô phỏng xác thực. Cần kiểm tra giao diện và kết nối Supabase thực trên localhost theo các bước trên; kiểm tra đồng thời PGlite không thay thế kiểm thử tải PostgreSQL thật.
