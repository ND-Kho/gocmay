# Luồng Góc Máy đã thống nhất

## Phạm vi

Website một cửa hàng, khách và admin; trải nghiệm mua hàng tham khảo các sàn thương mại điện tử. Chạy localhost. COD, phí giao hàng cố định 30.000đ/đơn. Admin mô phỏng cập nhật vận chuyển, chưa tích hợp hãng giao hàng.

## Luồng mục tiêu

- Xem/tìm/lọc sản phẩm, đăng nhập, thêm giỏ, chọn dòng thanh toán, nhập/chọn địa chỉ, xem giá và phí, xác nhận đặt.
- Backend kiểm tra giá/tồn; lưu tên, SKU, giá và địa chỉ tại thời điểm đặt; giữ số lượng đã mua và xóa dòng tương ứng khỏi giỏ trong cùng giao dịch.
- Chờ xác nhận > Đang chuẩn bị hàng > Đang giao > Đã giao > Hoàn tất.
- Đã giao nghĩa là giao thành công và thu COD; hoàn tất khi khách xác nhận hoặc hết thời gian chờ được cấu hình. Tự hoàn tất sau 7 ngày kể từ giao thành công; localhost xử lý lúc server chạy, bắt kịp khi khởi động lại.
- Chờ xác nhận: khách tự hủy; đang chuẩn bị: khách yêu cầu và shop duyệt/từ chối có lý do. Chờ duyệt phải chặn bàn giao. Admin được chủ động hủy trước khi giao, có lý do.
- Đang giao không hủy trực tiếp. Giao thất bại có thể giao lại hoặc chuyển Đang hoàn về > Đã hoàn về. Chỉ nhập lại hàng thực nhận và còn bán được.
- Trả toàn bộ đơn trong 7 ngày từ khi giao thành công: khách gửi lý do/ảnh, shop duyệt/từ chối, khách gửi hàng, shop kiểm tra và xử lý hoàn tiền. Xác nhận nhận hàng không xóa quyền yêu cầu trong thời hạn.
- Thanh toán tách riêng khỏi trạng thái giao hàng. Chưa thu COD, đã thu, chờ hoàn, đã hoàn. Hoàn tiền thủ công phải có ghi nhận; duyệt trả hàng không phải đã chuyển tiền.
- Tồn: thêm giỏ không giữ; đặt thành công giảm số lượng có thể bán; hủy trước giao hoàn một lần; giao không trừ lần nữa; hoàn về cần kiểm tra.
- Đơn hủy không mở lại. Mua lại dùng giá/tồn hiện tại.
- Đánh giá dành cho khách đã nhận hàng, gắn đơn mua. Chi tiết giới hạn/chỉnh sửa đánh giá sẽ chốt khi triển khai.

## Các bước bàn giao

1. Khách hủy, yêu cầu hủy, shop xử lý, chặn bàn giao, lịch sử: migration 005.
2. Đã giao/hoàn tất, khách xác nhận, giao thất bại/hoàn về: migration 006; xem GIAO_NHAN_HANG.md.
3. Trả hàng và hoàn tiền theo chính sách trên, xem [hướng dẫn GM-203](TRA_HANG_HOAN_TIEN.md).
4. Chọn dòng thanh toán, sổ địa chỉ, đánh giá, mua lại.

Mỗi bước được test riêng trên localhost trước khi triển khai bước tiếp theo. Không coi các chức năng mục tiêu là đã có trong source khi bước tương ứng chưa bàn giao.
