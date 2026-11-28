# Góc Máy — quản lý sản phẩm và phân quyền trên localhost

## Kiểm tra source đã gửi

Bản ZIP gốc có đủ các file cần thiết cho build và 27 bài kiểm thử cũ. Không có `.env`, `.env.example`, `.gitignore`, `node_modules`, `.git` trong ZIP.

- Không gửi `.env` và `node_modules` là đúng. Trên máy đang chạy, giữ nguyên `.env` đã cấu hình. Nếu chỉ xóa khỏi bản sao dùng để nén thì không cần làm gì thêm.
- `.env.example` là mẫu cho máy mới, không chứa cấu hình cá nhân. Bản cập nhật bổ sung lại mẫu này cùng `.gitignore`.
- Nếu đã xóa `.env` trên máy thật, khôi phục từ Recycle Bin/bản sao của chính mình. File mẫu không khôi phục được mật khẩu, URL kết nối hay chứng chỉ đã điền.
- Nếu đã xóa `node_modules` trên máy thật, chạy `npm ci` để cài lại từ lockfile.
- Không cần `.git` để chạy ứng dụng; nhưng xóa `.git` ở thư mục gốc sẽ làm mất lịch sử Git cục bộ. Chỉ loại thư mục đó khỏi bản ZIP.

## 1. Áp dụng bản cập nhật

Bản ZIP cập nhật chỉ chứa các file mới hoặc đã thay đổi, không phải bộ source chạy độc lập.

1. Dừng dev server bằng Ctrl+C.
2. Sao lưu thư mục source hiện tại trên máy cậu (bản sao riêng, không gửi kèm `.env`).
3. Giải nén ZIP cập nhật ra một thư mục khác.
4. Copy toàn bộ nội dung bên trong `Goc-May-Cap-Nhat-Quan-Tri` vào `D:\ThucTap\ThayThe\B1\Goc-May-Moc-1`. Chọn thay thế các file trùng tên; gộp thư mục, không xóa source cũ.
5. Giữ nguyên `.env` đang dùng. Không copy `.env.example` đè lên `.env`.
6. Tại terminal trong thư mục source, chạy:

```powershell
npm run db:migrate
npm run dev
```

Không có dependency mới, nên không cần cài lại nếu `node_modules` vẫn còn. Không cần chạy seed lại.

Kết quả migration mong đợi trên project hiện có:

```text
Migration 002_product_admin applied.
```

Script mới nhận biết `001_initial` đã áp dụng và chỉ chạy migration mới. Chạy lại báo `All migrations already applied.`. Nếu migration báo lỗi, dừng ở đó và gửi dòng thông báo/mã lỗi; không xóa bảng hay chạy lại SQL 001 bằng tay.

Migration 002 thêm cột phiên bản sản phẩm, trigger và quyền ghi cần thiết cho backend. Không đặt lại giá/tồn, không xóa tài khoản, không sửa file migration 001.

## 2. Chọn tài khoản admin

Tài khoản đăng ký qua ứng dụng vẫn luôn là customer. Không có API nâng quyền và không lấy quyền từ metadata do người dùng gửi lên.

1. Vào Supabase → Authentication → Users, chọn đúng email của tài khoản muốn làm quản trị và copy User UID.
2. Trong SQL Editor của chính project, thay `UUID_TAI_KHOAN_CUA_CAU` trong câu lệnh dưới bằng UID đó rồi chạy:

```sql
UPDATE app.profiles
SET role = 'admin'
WHERE id = 'UUID_TAI_KHOAN_CUA_CAU'::uuid
  AND status = 'active'
RETURNING id, display_name, role, status;
```

Chỉ tiếp tục khi kết quả trả về đúng một tài khoản dự định nâng quyền. Nếu không có dòng nào, kiểm tra UID và hồ sơ, không bỏ điều kiện WHERE.

3. Quay lại localhost và F5. Mở Tài khoản → Quản lý sản phẩm.
4. Giữ một tài khoản thứ hai ở vai trò customer để kiểm tra phân quyền.

Nếu cần trả lại quyền customer, dùng cùng UID:

```sql
UPDATE app.profiles SET role = 'customer'
WHERE id = 'UUID_TAI_KHOAN_CUA_CAU'::uuid
RETURNING id, display_name, role;
```

Các thao tác SQL này dùng quyền quản trị trong Dashboard, không thay `DATABASE_URL` của ứng dụng sang tài khoản postgres.

## 3. Cách dùng

- Thêm sản phẩm: tên, SKU, đường dẫn không dấu (slug), một trong năm danh mục hiện có, giá VNĐ nguyên, trạng thái, tồn ban đầu, màu hình minh họa và thông số.
- SKU dùng chữ/số, dấu chấm, gạch dưới hoặc gạch ngang; backend đổi thành chữ hoa. SKU và slug phải duy nhất.
- Sản phẩm mới mặc định ẩn. Chuyển sang Đang bán khi muốn xuất hiện trên cửa hàng.
- Mỗi dòng thông số có dạng `Kết nối: Bluetooth / USB-C`. Tối đa 30 thông số, tên 80 ký tự và giá trị 500 ký tự.
- Sửa sản phẩm không sửa tồn kho. Muốn thay đổi tồn, bấm Tồn kho, nhập số lượng tồn mới (không phải số lượng cộng thêm) và lý do.
- Ví dụ tồn hiện tại 10, nhập tồn mới 13: lịch sử ghi +3. Nhập tồn mới 8: ghi -2.
- Không xóa cứng sản phẩm. Ẩn sản phẩm giữ nguyên lịch sử, phù hợp khi thêm đơn hàng sau này.
- Lịch sử hiển thị 50 lần gần nhất; dữ liệu cũ vẫn được lưu trong database.
- Khi hai màn hình cùng sửa một sản phẩm, chỉ bản còn đúng phiên bản mới được lưu. Màn hình còn lại nhận thông báo xung đột; bấm tải dữ liệu mới nhất và nhập lại thay đổi. Không tự ghi đè.

## 4. Kiểm tra trên máy của cậu

| Bước | Kết quả mong đợi |
| --- | --- |
| Admin thêm sản phẩm ẩn, tồn đầu 10 | Tạo thành công; lịch sử tồn đầu +10; cửa hàng không thấy |
| Chuyển sản phẩm sang Đang bán | Sau đóng quản trị, cửa hàng tải lại và thấy sản phẩm |
| Sửa giá, tên và thông số | Danh sách/chi tiết phản ánh dữ liệu mới |
| Điều chỉnh tồn 10 → 7 và nhập lý do | Tồn còn 7; lịch sử -3, có tên người thao tác |
| Tạo SKU hoặc slug đã tồn tại | API trả 409, không tạo sản phẩm trùng |
| Nhập giá/tồn âm hoặc số thập phân | Bị chặn; API cũng kiểm tra độc lập với form |
| Mở hai tab, cùng sửa một sản phẩm | Tab lưu sau nhận 409 nếu dùng phiên bản cũ |
| Chuyển sang tài khoản customer | Không hiện nút quản trị; yêu cầu API quản trị bị từ chối |
| Ẩn sản phẩm đã thử | Khách không thấy ở danh sách, chi tiết trả 404; lịch sử vẫn còn |

### Kiểm tra quyền bằng DevTools mà không copy token

Đăng nhập admin, mở Quản lý sản phẩm. Trong Network, chọn yêu cầu `products` có đường dẫn `/api/admin/products`, xem Response trả 200.

Giữ tab đó, vào Supabase SQL Editor tạm chuyển đúng tài khoản này về customer bằng câu SQL ở phần 2. Quay lại bảng quản trị còn mở và bấm Tìm. API phải trả 403 dù giao diện cũ còn hiện nút admin. Sau đó nâng lại đúng tài khoản lên admin và F5.

Cách này kiểm chứng backend đọc lại quyền từ DB trên từng yêu cầu, không chỉ dựa vào việc ẩn nút trên giao diện. Không cần gửi hoặc dán access token vào chat.

## 5. API và thiết kế backend

Các đường dẫn dưới đều yêu cầu token Supabase hợp lệ, hồ sơ active và role admin được đọc từ DB. Không nhận actor/role/user_id trong body để cấp quyền.

| Method | Endpoint | Chức năng |
| --- | --- | --- |
| GET | /api/admin/categories | Danh mục có trạng thái |
| GET | /api/admin/products | Danh sách gồm cả sản phẩm ẩn; q/status/page/limit |
| GET | /api/admin/products/:id | Chi tiết để chỉnh sửa, gồm version |
| POST | /api/admin/products | Tạo sản phẩm + tồn đầu, trả 201 |
| PUT | /api/admin/products/:id | Sửa thông tin, giá, trạng thái; yêu cầu version |
| POST | /api/admin/products/:id/stock | Đặt tồn mới; yêu cầu version, stockQuantity, reason |
| GET | /api/admin/products/:id/inventory | 50 thay đổi tồn gần nhất |

Giá tối đa 1 tỷ VNĐ, tồn tối đa 2.147.483.647 và không âm; đầu vào chỉ nhận trường được khai báo. Giá/tồn phải là số nguyên JSON, không nhận chuỗi số. API công khai vẫn chỉ trả sản phẩm active trong danh mục active.

Tạo sản phẩm + ghi tồn ban đầu là một câu SQL với CTE. Điều chỉnh tồn khóa dòng, kiểm tra version và ghi lịch sử trong một câu SQL; lỗi ở phần ghi lịch sử hoàn tác cả thay đổi tồn. Lặp lại yêu cầu đã thành công với version cũ trả 409, không ghi thêm lịch sử. Tham khảo [PostgreSQL — Data-modifying CTE](https://www.postgresql.org/docs/current/queries-with.html#QUERIES-WITH-MODIFYING).

Ranh giới quyền: `gocmay_api` là tài khoản backend tin cậy, Express chịu trách nhiệm xác thực và quyền của người dùng cuối. Role này có quyền đọc/ghi sản phẩm và thêm lịch sử cần thiết, không được sửa quyền hồ sơ, xóa sản phẩm, sửa/xóa lịch sử. Role trình duyệt `anon`/`authenticated` vẫn không được truy cập schema `app`. Không công khai schema `app` qua Data API.

## 6. Đã kiểm tra và giới hạn

- ZIP gốc: build/typecheck và 27 kiểm thử đều đạt.
- Bản cập nhật: build/typecheck và 68 kiểm thử đều đạt, gồm quyền, validate, conflict, rollback lịch sử, migration mới và nâng cấp từ 001.
- Kiểm thử dùng PGlite với quyền SQL thật; danh tính Supabase được mô phỏng chỉ trong test. Hai yêu cầu cùng version được kiểm tra ở API, chưa phải stress test nhiều kết nối PostgreSQL cloud.
- Chưa chạy migration trên Supabase của cậu, chưa thao tác màn hình quản trị bằng tài khoản thật. Cậu kiểm tra theo phần 4 sau khi áp dụng.
- Giữ nguyên hình minh họa hiện tại; chưa làm upload ảnh, quản lý danh mục, giỏ hàng, đặt hàng hoặc gợi ý sản phẩm trong bản cập nhật này.
- Không có thay đổi triển khai lên host; source và ứng dụng tiếp tục chạy localhost.
