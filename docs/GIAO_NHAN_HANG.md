# Bước 2 — Giao hàng, nhận hàng và hoàn về kho

## Cài localhost

Áp dụng sau migration 005 (bản Hủy đơn đã test).

1. Ctrl+C để dừng server, sao lưu source.
2. Giải nén ZIP ra ngoài rồi chép toàn bộ src, server, scripts, database, docs vào thư mục project chứa package.json. Gộp thư mục, thay file trùng. Giữ .env, chứng chỉ và tất cả migration cũ.
3. npm run db:migrate — cần thấy Migration 006_order_delivery applied.
4. npm run dev rồi tải lại trình duyệt. Không cần seed hay cài dependency mới.

## Luồng thành công

Admin xác nhận > Đang chuẩn bị hàng > Đã bàn giao vận chuyển > Đang giao.
Admin chỉ bấm “Giao thành công · đã thu COD” sau khi đã xác minh việc giao/thu tiền. Đây là mô phỏng vận chuyển trong đồ án, không có kết nối hãng giao hàng hoặc ngân hàng.
Đơn chuyển Đã giao, ghi ngày giao và Đã thu COD. Khách mở chi tiết và bấm Đã nhận được hàng để hoàn tất. Admin không có nút hoàn tất trực tiếp.
Nếu khách không bấm: hệ thống tự hoàn tất sau 7 ngày từ lúc giao thành công. Server kiểm tra khi khởi động và mỗi phút, tối đa 500 đơn mỗi lượt. Server tắt thì không chạy; khi mở lại sẽ xử lý đơn quá hạn. Không đổi thời điểm giao thành công khi xác nhận hoặc tự hoàn tất.
Đơn hoàn tất cũ giữ nguyên; không tự bịa ngày giao hoặc xác nhận thu tiền cho dữ liệu cũ. Giao diện ghi “Đơn cũ: chưa có ghi nhận thu COD riêng”.

## Giao thất bại

- Khi Đang giao, admin nhập lý do và Ghi nhận giao thất bại. Đơn vẫn Đang giao để thử giao lại, tồn không tăng, chưa thu COD.
- Giao lại thành công: bấm Giao thành công · đã thu COD.
- Không giao nữa: nhập lý do và bấm Kết thúc giao · hoàn về shop. Đơn chuyển Đang hoàn về, tồn vẫn chưa tăng.
- Khi hàng đã về: nhập từng dòng Thực nhận và Còn bán được, nhập kết quả kiểm tra, đánh dấu xác nhận rồi Xác nhận đã nhận hàng hoàn.
- Chỉ số Còn bán được được cộng lại kho đúng một lần. Hỏng/thiếu ghi trong kết quả kiểm tra. COD chưa thu tiền không phát sinh hoàn tiền.

## Test gợi ý

Dùng Chrome thường cho admin, ẩn danh cho khách.

1. Đơn A: đặt 2 sản phẩm > admin xác nhận/bàn giao/giao thành công. Kiểm tra trạng thái Đã giao, Đã thu COD, tồn không bị trừ lần nữa. Khách xác nhận nhận > Hoàn tất; F5 giữ nguyên.
2. Đơn B: ghi nhận giao thất bại 1 lần, khách thấy lý do; tồn không tăng. Sau đó giao thành công và xác nhận nhận.
3. Đơn C: giao thất bại > hoàn về. Tồn chưa tăng. Khi kiểm nhận, nhập Thực nhận=2, Còn bán được=1, ghi 1 sản phẩm hỏng. Xác nhận: chỉ cộng kho 1; F5 không cộng thêm.
4. Khách không được tự chuyển Đang giao thành Đã giao; không hủy đơn đang giao/đã giao. Luồng yêu cầu hủy ở bước trước vẫn chặn bàn giao.
5. Cơ chế 7 ngày đã được kiểm tra tự động bằng dữ liệu test có hạn ở quá khứ. Không cần chờ 7 ngày hoặc sửa giờ máy/database thật để test thủ công.

## Phạm vi

Đã có: giao thành công, xác nhận nhận hàng, tự hoàn tất 7 ngày, ghi nhận giao thất bại, nhận hàng hoàn và nhập kho có kiểm tra.
Bản giao nhận trong tài liệu này mô tả migration 006. Luồng trả hàng sau giao thành công và hoàn tiền COD được bổ sung ở migration 007. Xem [hướng dẫn GM-203](TRA_HANG_HOAN_TIEN.md).
Kiểm tra tự động dùng PGlite và xác thực giả lập. Chưa xác minh giao diện trên máy bạn hoặc vận hành PostgreSQL Supabase thật.
