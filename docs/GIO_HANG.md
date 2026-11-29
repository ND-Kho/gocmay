# Góc Máy — giỏ hàng theo tài khoản

Bản cập nhật áp dụng SAU gói quản trị và bản sửa lỗi chuyển tab. Chỉ thay các file có trong gói; không phải source độc lập.

## Áp dụng trên máy của cậu

1. Dừng server bằng Ctrl+C và sao lưu source đang chạy.
2. Giải nén gói cập nhật. Copy các thư mục/file bên trong `Goc-May-Cap-Nhat-Gio-Hang` vào thư mục source cũ, gộp thư mục và thay thế file trùng.
3. Giữ nguyên `.env` và các file cũ không có trong gói. Không có dependency mới, không cần npm ci nếu node_modules vẫn có.
4. Chạy:

```powershell
npm run db:migrate
npm run dev
```

Trên bản đã chạy 002, kết quả mong đợi: `Migration 003_cart applied.`. Không cần seed lại. Migration không đổi role tài khoản, giá/tồn sản phẩm; thêm quyền cho API và cột version của dòng giỏ.

F5 trình duyệt. Mở chi tiết sản phẩm → chọn số lượng → Thêm vào giỏ. Bấm **Xem giỏ hàng** sau thông báo thêm thành công hoặc mở **Giỏ hàng** ở đầu trang. Tích các món muốn mua và bấm **Mua hàng** để mở bước đặt COD. Chế độ preview vẫn không có giỏ; giữ APP_MODE=live và VITE_DATA_MODE=live như cấu hình hiện tại.

## Quy tắc

- Cần đăng nhập để lưu giỏ. Customer và admin đều có giỏ riêng; admin cũng không được sửa giỏ người khác qua API này.
- Thêm cùng sản phẩm sẽ cộng vào dòng hiện có, không tạo dòng trùng. Số lượng tổng mỗi sản phẩm từ 1 đến 99 và không vượt tồn hiện tại.
- Cập nhật số lượng là đặt số lượng mới, không phải cộng thêm.
- Xóa dùng nút Xóa; không dùng số lượng 0.
- Backend xác định chủ giỏ qua token và hồ sơ trong DB. Client không gửi user_id hoặc giá; nếu cố gửi trường không được phép, API trả 400.
- Giá trong giỏ lấy từ database khi tải. Nếu admin đổi giá thì tải lại giỏ để thấy giá mới. Giá chưa được cố định như giá chốt đơn.
- Sản phẩm bị ẩn/ngừng bán hoặc thiếu tồn vẫn hiện trong giỏ kèm thông báo để người dùng sửa/xóa; không tự xóa mất lựa chọn.
- Tạm tính chỉ cộng các dòng đang bán, đủ số lượng và được tích chọn. Nút tăng hoặc giảm số lượng cập nhật thành tiền ngay. Dòng không đủ điều kiện được ghi chú và loại khỏi tổng, không tự giảm số lượng.
- Tồn kho được giữ khi khách xác nhận đặt đơn. Hệ thống kiểm tra lại giá, số lượng và tồn kho trước bước đặt COD và khi tạo đơn. Các món chưa chọn vẫn nằm trong giỏ.
- Mỗi dòng có version. Hai tab cùng cập nhật/xóa một dòng: bản cũ trả 409 và cần Tải lại giỏ. Hai yêu cầu thêm sản phẩm được cộng theo số lượng hiện có bằng UPSERT.
- Không tự lặp lại yêu cầu ghi khi mạng lỗi. Nếu không rõ lần thêm đã thành công chưa, mở/tải lại giỏ kiểm tra trước khi thêm lần nữa.
- Giỏ lưu ở database, giữ lại qua F5/đăng xuất/khởi động lại localhost. Khi đổi tài khoản, giao diện giỏ được khởi tạo riêng để không hiện dữ liệu tài khoản cũ.

## Kiểm tra thủ công

| Tình huống | Mong đợi |
| --- | --- |
| Chưa đăng nhập, bấm Giỏ hàng | Được mời đăng nhập, không hiện giỏ của ai khác |
| Thêm sản phẩm còn ít nhất 3 chiếc, lần đầu 2 rồi lần sau 1 | Một dòng, số lượng 3 |
| Đổi số lượng thành 2 | Giỏ còn 2, tạm tính thay đổi theo giá DB |
| F5, đăng xuất rồi đăng nhập lại tài khoản đó | Giỏ vẫn còn |
| Đăng nhập tài khoản thứ hai | Chỉ thấy giỏ riêng của tài khoản thứ hai |
| Đòi số lượng lớn hơn tồn / số thập phân / âm | Form hoặc API chặn, không ghi dữ liệu sai |
| Admin đổi giá, khách bấm Tải lại giỏ | Giá và tạm tính cập nhật |
| Admin giảm tồn xuống dưới số lượng trong giỏ | Tải lại thấy cảnh báo, có thể giảm số lượng hoặc xóa |
| Admin ẩn sản phẩm đã có trong giỏ | Tải lại thấy ngừng bán, có thể xóa |
| Hai tab cùng sửa một dòng giỏ đang có | Lần lưu sau từ version cũ trả 409; không ghi đè |
| Xóa một dòng | Chỉ xóa dòng trong giỏ người đang đăng nhập, không sửa tồn kho |

Cậu chưa cần thử toàn bộ một lượt. Bắt đầu bằng thêm → sửa số lượng → F5 → xóa, rồi kiểm tra hai tài khoản.

## API

Tất cả route cần phiên đăng nhập hợp lệ và hồ sơ active, trả Cache-Control: no-store.

| Method | Endpoint | Body |
| --- | --- | --- |
| GET | /api/cart | Không có |
| POST | /api/cart/items | productId, quantity (số lượng cộng thêm) |
| PUT | /api/cart/items/:id | quantity (số lượng mới), version |
| DELETE | /api/cart/items/:id | version |

`:id` là ID dòng giỏ, không phải ID sản phẩm. Các thao tác sửa/xóa đối chiếu cả id và user_id từ backend; giỏ của người khác trả 404. POST trả 200 cho cả tạo mới và cộng dòng đã có, PUT/DELETE trả 200. Số nguyên JSON mới hợp lệ, không dùng chuỗi số.

SQL cấp quyền gocmay_api trên cart_items, giữ quyền anon/authenticated bị từ chối ở schema app. Express là nơi xác thực chủ giỏ cho tài khoản backend tin cậy. Không thêm schema app vào exposed schemas.

## Kiểm tra đã chạy

Build/typecheck đạt; 100 kiểm thử hiện tại đạt trên PGlite/API, bao gồm tài khoản khác, dữ liệu giả giá/chủ giỏ, tồn kho, giá thay đổi, sản phẩm ẩn, giới hạn 99, xung đột version, thêm đồng thời và migration nâng cấp.

Danh tính Supabase được mô phỏng chỉ trong test. Chưa chạy migration 003 hoặc kiểm tra giao diện giỏ trực tiếp với Supabase thật của cậu. Kiểm tra đồng thời bằng PGlite không phải bài kiểm tra tải nhiều kết nối Postgres cloud.

Khách có thể quay lại giỏ từ bước đặt COD để đổi các món được chọn.
