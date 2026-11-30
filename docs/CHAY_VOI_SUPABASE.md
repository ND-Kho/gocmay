# Chạy Góc Máy với Supabase

Cấu hình dưới đây dùng một project Supabase riêng để thử đầy đủ luồng khách hàng và quản trị. Thực hiện từ thư mục gốc của repo, sau khi đã chạy `npm ci`.

## 1. Khởi tạo cơ sở dữ liệu

1. Sao chép `.env.example` thành `.env` nếu chưa có cấu hình.
2. Trong project Supabase, mở **Connect → Session pooler** để lấy chuỗi kết nối. Điền mật khẩu PostgreSQL vào chuỗi và lưu vào `MIGRATION_DATABASE_URL`. Mã hóa URL cho ký tự đặc biệt trong mật khẩu.
3. Giữ `DATABASE_SSL=true`. Nếu môi trường cần CA do Supabase cung cấp, tải chứng chỉ của project và chuyển sang Base64 để điền vào `DATABASE_CA_BASE64`.
4. Chạy hai lệnh sau. Lệnh thứ nhất áp dụng các migration còn thiếu đến `010_customer_reputation`. Lệnh thứ hai thêm danh mục và sản phẩm ban đầu để có dữ liệu thao tác.

```sh
npm run db:migrate
npm run db:seed
```

## 2. Cấu hình ứng dụng

Sau khi migrate, dùng **SQL Editor** của project thử nghiệm để tạo login PostgreSQL cho Express. Thay giá trị mật khẩu giữ chỗ trước khi chạy.

```sql
CREATE ROLE gocmay_runtime WITH LOGIN INHERIT PASSWORD 'THAY_BANG_MAT_KHAU_RIENG';
GRANT gocmay_api TO gocmay_runtime;
```

Điền các biến sau vào `.env`.

| Biến | Giá trị |
| --- | --- |
| `APP_MODE`, `VITE_DATA_MODE` | `live` |
| `DATABASE_URL` | Chuỗi Session pooler với username `gocmay_runtime.<project-ref>` và mật khẩu của login vừa tạo |
| `SUPABASE_URL`, `VITE_SUPABASE_URL` | Cùng Project URL HTTPS |
| `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Cùng publishable key |
| `CLIENT_ORIGIN` | `http://localhost:3000` |
| `VITE_API_BASE_URL` | Để trống để giao diện gọi API cùng địa chỉ |
| `ORDER_COMPLETION_MODE` | `worker` cho project thử cục bộ |

Giữ URL quản trị PostgreSQL trong `MIGRATION_DATABASE_URL` cho hai lệnh database. Frontend chỉ dùng Project URL và publishable key. Tệp `.env` được Git bỏ qua.

Trong **Authentication → URL Configuration**, thêm `http://localhost:3000` vào Redirect URLs để liên kết xác nhận email có thể quay về ứng dụng.

## 3. Chạy và tạo tài khoản kiểm thử

```sh
npm run dev
```

Mở [trang chủ](http://localhost:3000) và kiểm tra [readiness](http://localhost:3000/api/ready). Readiness trả HTTP 200 với `{"status":"ready"}` khi các phụ thuộc sẵn sàng.

Đăng ký hai tài khoản. Dùng một tài khoản làm khách và [cấp quyền quản trị cho tài khoản còn lại](QUAN_TRI_SAN_PHAM.md#tạo-tài-khoản-quản-trị). Có thể thử trên hai hồ sơ trình duyệt để giữ hai phiên riêng.

Tham khảo [chuỗi kết nối PostgreSQL](https://supabase.com/docs/guides/database/connecting-to-postgres) và [cấu hình chuyển hướng Auth](https://supabase.com/docs/guides/auth/redirect-urls).
