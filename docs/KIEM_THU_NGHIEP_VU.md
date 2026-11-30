# Kiểm thử nghiệp vụ

Bắt đầu với [bản Render](https://goc-may.onrender.com) để thử catalogue hoặc tài khoản khách. Khi cần cả vai trò quản trị, có thể dùng [Supabase riêng](CHAY_VOI_SUPABASE.md) và tạo hai tài khoản thử nghiệm.

## Catalogue và đặt COD

1. Tìm sản phẩm theo tên hoặc SKU. Thử lọc danh mục, lọc còn hàng và sắp xếp **Bán chạy**.
2. Đăng nhập khách, mở vài sản phẩm cùng danh mục rồi chuyển sang tab khác và quay lại. Kiểm tra kệ **Gợi ý cho bạn** trên trang chủ.
3. Thêm hai sản phẩm còn hàng vào giỏ. Chọn một dòng, bấm **Mua hàng** và nhập thông tin giao hàng thử. Kiểm tra tổng tiền gồm dòng được chọn và phí giao 30.000đ.
4. Đặt đơn COD, mở **Đơn hàng của tôi**. Dòng đã mua rời giỏ, dòng còn lại vẫn còn. Tồn kho giảm theo số lượng đã đặt.

## Xử lý đơn hàng

| Ca thử | Thao tác và kết quả mong đợi |
| --- | --- |
| Giao thành công | Admin xác nhận, bàn giao vận chuyển và ghi nhận **Giao thành công · đã thu COD**. Khách bấm **Đã nhận được hàng** để hoàn tất. Nếu khách chưa xác nhận, tác vụ tự hoàn tất xử lý đơn đủ điều kiện sau 7 ngày. |
| Đánh giá sau mua | Sau khi nhận hàng, khách mở chi tiết đơn, chọn **Đánh giá sản phẩm**, nhập số sao và lý do. Thử mở chi tiết sản phẩm để đối chiếu đánh giá. |
| Hủy đơn | Khách hủy đơn đang chờ xác nhận, hoặc gửi yêu cầu hủy khi đơn đang chuẩn bị. Yêu cầu chờ duyệt chặn bàn giao. Tồn kho được hoàn một lần khi hủy thành công. |
| Giao thất bại | Admin ghi nhận giao thất bại, sau đó chọn giao lại hoặc hoàn về shop. Khi nhận hàng hoàn, chỉ số lượng thực nhận còn bán được được nhập kho. |
| Trả hàng và hoàn COD | Trong 7 ngày từ lúc giao thành công, khách gửi yêu cầu trả hàng có lý do và có thể đính kèm liên kết ảnh HTTPS. Admin duyệt, kiểm nhận, chốt nhận đủ và ghi nhận đã hoàn tiền. Số tiền hoàn là tiền hàng. Chỉ hàng còn bán được được cộng vào tồn. |
| Phân quyền | Đăng nhập tài khoản khách thứ hai và xác nhận danh sách chỉ hiện đơn của tài khoản đó. Tài khoản khách không có mục quản trị. |

Có thể chạy `npm test` để kiểm tra các ca tự hoàn tất sau 7 ngày và cập nhật tồn kho với dữ liệu kiểm thử.
