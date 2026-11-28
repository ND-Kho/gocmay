# Góc Máy — cửa hàng phụ kiện máy tính

Project thương mại điện tử phụ kiện máy tính cho đề tài của Nguyễn Đăng Khoa. Phát triển và kiểm tra trên localhost; database và Auth dùng project Supabase của chủ dự án.

**Bản cloud:** [Hướng dẫn triển khai Render + Supabase](docs/TRIEN_KHAI_RENDER.md).

**Trả hàng, hoàn COD:** [Hướng dẫn GM-203](docs/TRA_HANG_HOAN_TIEN.md).

**Bản cập nhật giỏ hàng:** [docs/GIO_HANG.md](docs/GIO_HANG.md).

**Hướng dẫn quản trị, chọn admin và kiểm tra:** [docs/QUAN_TRI_SAN_PHAM.md](docs/QUAN_TRI_SAN_PHAM.md).

## Chức năng hiện tại

- Catalogue: 5 danh mục, 40 sản phẩm minh họa ban đầu; tìm kiếm có/không dấu, lọc giá/tồn kho, sắp xếp, phân trang, chi tiết sản phẩm.
- [Gợi ý cho bạn](docs/GOI_Y_SAN_PHAM.md) xếp tối đa 4 sản phẩm theo lịch sử xem của tài khoản và điểm phổ biến theo tháng.
- Tài khoản: đăng ký/đăng nhập/đăng xuất bằng Supabase Auth; API xác minh token và đọc role/status từ database.
- Quản trị: thêm, sửa, ẩn/hiện sản phẩm; chỉnh giá, thông số; điều chỉnh tồn kho kèm lý do/người thực hiện; chống ghi đè bản chỉnh sửa cũ.
- Cơ sở dữ liệu: schema app, 16 bảng nghiệp vụ và bảng kỹ thuật schema_migrations. Migration 007 bổ sung trả hàng và hoàn tiền COD. Migration 008 bổ sung gợi ý và điểm phổ biến.

Giỏ hàng đã có thêm/xóa/sửa số lượng, lưu theo tài khoản, kiểm tra giá/tồn và xung đột phiên bản. Thêm giỏ chưa giữ hàng.

Đơn COD có các bước xác nhận, giao, hủy, hoàn hàng khi giao thất bại và trả hàng sau giao thành công. Ảnh minh chứng trả hàng được gửi bằng liên kết HTTPS tùy chọn.

## Chạy trên máy cá nhân

Yêu cầu Node.js 24 trở lên. Dùng npm và package-lock.json đi kèm.

Với máy mới, chạy `npm ci`, copy `.env.example` thành `.env` rồi cấu hình. Với máy đã chạy được, **giữ nguyên `.env`**; không chép mẫu đè lên cấu hình hiện tại.

```powershell
npm run db:migrate
npm run dev
```

Mở http://localhost:3000. Không cần chạy seed lại khi nâng cấp; `npm run db:seed` chỉ dùng khi cần khởi tạo catalogue mẫu. Seed không đặt lại giá/tồn các sản phẩm đã tồn tại.

- Live: `APP_MODE=live`, `VITE_DATA_MODE=live`; điền DB URL cho login riêng kế thừa gocmay_api, CA và URL/publishable key Supabase. MIGRATION_DATABASE_URL dùng tài khoản quản trị riêng chỉ cho script. Không dùng secret/service-role key ở frontend.
- Local cùng origin: `CLIENT_ORIGIN=http://localhost:3000`, `VITE_API_BASE_URL` để trống.
- Preview mặc định: PGlite tạm trong bộ nhớ, không bật đăng nhập/quản trị; không dùng để lưu dữ liệu thật.
- Bản static preview: frontend dùng dữ liệu mẫu đóng gói, không có chức năng backend live.

Sau khi đổi `.env`, khởi động lại server. Hình và dữ liệu seed là minh họa, không phải báo giá thực tế.

## Kiểm tra và build

```powershell
npm test
npm run build
npm start
```

Build gồm typecheck, frontend dist và backend build. Đặt `VITE_DATA_MODE` rõ ràng trước khi build. Khi chạy `npm start`, `APP_MODE` phải khớp với chế độ đã build. Dùng `live` cho bản phục vụ dữ liệu thật.

`/api/health` kiểm tra tiến trình HTTP. Dùng `/api/ready` để kiểm tra live trước khi chuyển traffic. Endpoint này trả 503 khi runtime không truy cập được các bảng hoặc hàm nghiệp vụ cần thiết, khi Supabase Auth không phản hồi thành công, hoặc khi đang chạy preview.

Bản GM-203 đạt 169 ca Vitest và build preview/live với cấu hình thử. Kiểm thử dùng PGlite và danh tính mô phỏng. Hướng dẫn thao tác trên môi trường demo nằm trong tài liệu GM-203.

## Cấu trúc

- src: giao diện React; components/AdminProducts.tsx là màn hình quản trị tối thiểu.
- server: Express, xác thực, API, SQL và kiểm thử.
- shared: kiểu dữ liệu và catalogue minh họa.
- database/migrations: migration theo thứ tự, không sửa migration đã áp dụng.
- scripts: dev server, migrate, seed.
- docs: hướng dẫn bản hiện tại; MILESTONE_1.md lưu ghi nhận mốc ban đầu.

Không đưa `.env`, mật khẩu DB, token vào Git hoặc ZIP chia sẻ. Chỉ chủ dự án nâng vai trò admin qua SQL Editor, theo UUID tài khoản đã đối chiếu.

### Đặt hàng COD

Xem [hướng dẫn cập nhật và kiểm tra đặt hàng](docs/DAT_HANG_COD.md). Phí giao hàng cố định 30.000đ/đơn, migration `004_orders.sql`.
