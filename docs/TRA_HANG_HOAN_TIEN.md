# Trả hàng sau giao thành công và hoàn COD

## Luồng thao tác

1. Khách mở **Đơn của tôi → Xem chi tiết → Trả hàng và hoàn tiền**. Chủ đơn COD đã thu tiền có thể gửi một yêu cầu trả toàn bộ đơn trước mốc 7 ngày tính từ lúc giao thành công. Lý do là bắt buộc. Có thể đính kèm một liên kết HTTPS đến ảnh minh chứng.
2. Admin mở **Quản lý đơn → Xem chi tiết** để duyệt hoặc từ chối cùng lý do. Khách theo dõi kết quả trong chi tiết đơn.
3. Khi hàng về, admin nhập số **thực nhận đúng sản phẩm** và số **còn bán được** theo từng dòng. **Lưu kiểm nhận** ghi kết quả để bổ sung hàng thiếu hoặc sai. Khi đủ hàng, **Chốt nhận đủ hàng** đưa đơn sang chờ hoàn COD và cộng tồn đúng phần còn bán được. Hàng hỏng được chấp nhận trả có thể ghi số còn bán được bằng 0.
4. Tiền hoàn bằng tiền hàng trên đơn. Ví dụ đơn 200.000đ tiền hàng và 30.000đ phí giao có số tiền hoàn 200.000đ. Sau khi chuyển khoản hoặc hoàn thủ công, admin nhập ghi chú đối chiếu và bấm **Xác nhận đã hoàn tiền**.

Ngày giao và lịch sử xác nhận nhận hàng được giữ để đối chiếu. Tác vụ 7 ngày bỏ qua đơn đang trả hàng hoặc đã kiểm nhận hàng trả. Khi shop từ chối, đơn vẫn ở trạng thái đã giao có thể tự hoàn tất theo lịch ban đầu. Đơn cũ thiếu ngày giao hoặc ghi nhận thu COD hiển thị lý do chưa thể xét trả.

## Chuẩn bị bản demo

Môi trường cần Node.js 24 trở lên. Dùng `npm ci` khi cài ở thư mục mới. Chạy `npm test` để kiểm thử với PGlite và tài khoản giả lập, hoặc `npm run build` sau khi chọn mode trong cấu hình. Bản dùng Supabase cần migration 007 cùng phiên bản source này.

Khi đã được duyệt áp dụng trên Supabase demo, dùng cấu hình môi trường của chủ dự án, dừng bản đang chạy và chạy `npm run db:migrate` trên đúng database đã chọn. Migration runner đọc ledger, áp dụng các version còn thiếu và bỏ qua version đã ghi. Sau đó chạy từ thư mục mới, xác nhận ledger có `007_order_returns`, `/api/health` và `/api/ready` trả HTTP 200. Thử trên đơn demo đã thu COD và dùng tài khoản khách hoặc admin đúng vai trò.

Khi cần quay lại phiên bản ứng dụng B2, giữ lại thông tin yêu cầu trả và thanh toán đã ghi. Đánh giá việc quay bản trước với dữ liệu đang ở trạng thái chờ hoàn hoặc đã hoàn trước khi mở lại cho người dùng.
