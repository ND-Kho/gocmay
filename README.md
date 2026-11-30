# Góc Máy

Website bán phụ kiện máy tính cho đề tài thực tập thay thế của Nguyễn Đăng Khoa. Ứng dụng sử dụng React, TypeScript, Express và Supabase.

## Chạy thử nhanh

- [Mở website trên Render](https://goc-may.onrender.com) để dùng thử trực tiếp trên trình duyệt. Có thể xem sản phẩm ngay, hoặc đăng ký tài khoản để thử giỏ hàng, đặt COD và gợi ý cá nhân.
- Để chạy mã nguồn trên máy, cài **Git và Node.js 24 trở lên**, sau đó mở terminal và chạy các lệnh sau.

```sh
git clone https://github.com/ND-Kho/gocmay.git
cd gocmay
npm ci
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000). Bản chạy mặc định dùng PostgreSQL nhúng (PGlite) trong bộ nhớ với 40 sản phẩm để thử tìm kiếm, lọc, sắp xếp và xem chi tiết. Đăng nhập, giỏ hàng, đặt hàng và quản trị dùng chế độ live với [Supabase](docs/CHAY_VOI_SUPABASE.md).

## Chức năng

| Khách hàng | Quản trị viên |
| --- | --- |
| Tìm kiếm và lọc sản phẩm, xem đánh giá, sắp xếp theo giá hoặc lượt bán, nhận gợi ý theo lịch sử xem. | Thêm, sửa, ẩn sản phẩm, cập nhật tồn kho và xem lịch sử thay đổi. |
| Chọn món trong giỏ để đặt COD, theo dõi, hủy hoặc yêu cầu trả hàng theo trạng thái đơn. | Xác nhận đơn, mô phỏng giao hàng, xử lý hủy, trả hàng và ghi nhận hoàn tiền. |
| Xác nhận đã nhận hàng và đánh giá sản phẩm đã mua đủ điều kiện. | Quản lý trạng thái và điểm uy tín của khách hàng. |

Xem [kịch bản kiểm thử nghiệp vụ](docs/KIEM_THU_NGHIEP_VU.md), [quy tắc gợi ý sản phẩm](docs/GOI_Y_SAN_PHAM.md) và [hướng dẫn triển khai Render](docs/TRIEN_KHAI_RENDER.md).

## Kiểm thử và build

Chạy `npm test` để kiểm thử API và nghiệp vụ với PGlite và danh tính kiểm thử.

Để chạy bản build ở chế độ preview, sao chép `.env.example` thành `.env` nếu chưa có cấu hình. File mẫu đã đặt `APP_MODE=preview` và `VITE_DATA_MODE=preview`.

```sh
npm run build
npm start
```

`/api/health` báo trạng thái tiến trình. `/api/ready` trả HTTP 200 khi bản live truy cập được PostgreSQL và Supabase Auth. Bản preview trả HTTP 503 ở `/api/ready`.

## Cấu trúc mã nguồn

| Thư mục | Nội dung |
| --- | --- |
| `src/` | Giao diện React |
| `server/` | API Express, xác thực, nghiệp vụ và kiểm thử |
| `shared/` | Kiểu dữ liệu và catalogue dùng chung |
| `database/` | Migration PostgreSQL và lịch tác vụ cloud |
| `scripts/` | Lệnh chạy dev, migrate và seed |
| `docs/` | Hướng dẫn cài đặt, triển khai và kiểm thử |
