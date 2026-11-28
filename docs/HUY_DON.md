# Bước 1 — Khách hủy đơn và shop duyệt yêu cầu

Áp dụng trên source đã cài bản Đặt hàng COD (migration 004).

## Cập nhật localhost

1. Dừng npm run dev bằng Ctrl+C. Sao lưu source hiện tại.
2. Giải nén patch vào thư mục khác. Chép TẤT CẢ thư mục src, server, database, docs vào đúng thư mục project chứa package.json, đồng ý thay thế file trùng tên. Không thay cả thư mục bằng cách xóa thư mục cũ: chỉ gộp nội dung.
3. Giữ nguyên .env, chứng chỉ và các migration cũ. Không cần seed hoặc cài thêm thư viện.
4. Chạy npm run db:migrate. Kết quả cần có Migration 005_order_cancellation applied.
5. Chạy npm run dev và tải lại trang.

Nếu chưa thấy nút: file giao diện liên quan là src/components/Orders.tsx. Bản này có chữ “Gửi yêu cầu hủy”. Không chỉ chép riêng file giao diện: server và migration cũng cần cập nhật.

## Hành vi trong bản này

- Khách mở Đơn hàng của tôi > Xem chi tiết.
- Chờ xác nhận: nhập lý do > Xác nhận hủy đơn. Hủy ngay, hoàn tồn một lần.
- Đang chuẩn bị hàng (trước đây ghi Đã xác nhận): nhập lý do > Gửi yêu cầu hủy. Đơn vẫn đang chuẩn bị, tồn chưa hoàn.
- Admin thấy nhãn Có yêu cầu hủy đang chờ xử lý trong danh sách. Mở chi tiết, nhập lý do xử lý rồi Chấp nhận hủy hoặc Từ chối hủy.
- Chờ xử lý: không bàn giao vận chuyển hoặc dùng nút hủy thông thường để né bước duyệt; backend cũng chặn.
- Chấp nhận: hủy đơn, hoàn tồn một lần, lưu cả lý do khách và shop.
- Từ chối: giữ đơn và tồn, cho phép bàn giao vận chuyển. Mỗi đơn có một yêu cầu hủy; sau từ chối khách liên hệ shop nếu cần hỗ trợ thêm.
- Admin vẫn được chủ động hủy trước khi giao khi không có yêu cầu đang chờ; bắt buộc lý do.
- Không hủy khi đang giao/hoàn tất.
- Các thao tác lặp không hoàn tồn hoặc ghi lịch sử thêm. Thông tin lịch sử cũ vẫn giữ nguyên, không tự suy đoán người thao tác trong dữ liệu cũ.

## Test bằng hai tài khoản (khách và admin)

1. Đơn A: đặt hàng, ghi nhận tồn. Khách hủy khi chờ xác nhận. F5, kiểm tra đã hủy và tồn chỉ hoàn một lần.
2. Đơn B: admin xác nhận. Khách tải lại đơn, gửi yêu cầu hủy. Tồn chưa tăng; admin không có nút bàn giao. Chấp nhận hủy và kiểm tra hoàn tồn.
3. Đơn C: như B nhưng admin từ chối có lý do. Khách đọc được lý do, đơn vẫn đang chuẩn bị; admin bàn giao được.
4. Đơn D: khách mở lúc chờ xác nhận, admin xác nhận ở tab khác. Khách bấm hủy từ màn hình cũ phải nhận thông báo đơn thay đổi; tải lại mới gửi yêu cầu hủy.
5. Tài khoản khách khác không xem/hủy được đơn của nhau.

Kiểm thử tự động dùng PGlite và token giả lập; chưa xác minh UI trên máy bạn hoặc tranh chấp trên PostgreSQL Supabase thực.

Đây là bước 1 của luồng đã thống nhất. Bản này CHƯA thêm Đã giao, xác nhận nhận hàng, giao thất bại, trả hàng/hoàn tiền, chọn dòng thanh toán hay đánh giá. Nhánh giao thành công hiện vẫn như bản trước cho đến bước 2.
