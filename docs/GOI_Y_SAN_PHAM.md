# Gợi ý sản phẩm

## Cách hiển thị

**Gợi ý cho bạn** tự hiện phía trên danh sách sản phẩm trên trang chủ khi khách đăng nhập. Kệ gợi ý ẩn khi khách tìm kiếm, lọc, đổi cách sắp xếp hoặc sang trang kết quả khác. Mở chi tiết sản phẩm sẽ cập nhật lịch sử. Khi quay lại tab Góc Máy sau khi chuyển sang tab khác, hệ thống tính lại nếu lịch sử 7 ngày đã thay đổi hoặc đã sang tháng mới. Mở website ở một tab mới tạo danh sách từ lịch sử hiện có. F5 giữ thứ tự danh sách của tab. Khi làm mới gợi ý, hệ thống đọc lại tên, giá, trạng thái bán và tồn kho.

Mỗi danh sách có tối đa 4 mẫu còn hàng, đang bán và thuộc danh mục đang hoạt động. Hệ thống ưu tiên danh mục có nhiều mẫu khác nhau đã xem, rồi đến danh mục được xem gần hơn. Trong mỗi danh mục, hệ thống loại mẫu đã xem trong 7 ngày. Khi thiếu mẫu phù hợp, hiển thị đúng số mẫu tìm được. Khách chưa có lịch sử nhận tối đa 4 mẫu trên toàn cửa hàng. Trong từng nhóm ưu tiên, hệ thống xếp tổng điểm đánh giá trước điểm phổ biến, sau đó mới xét ngày thêm mới và ID. Mỗi đánh giá từ 1 đến 5 sao đóng góp lần lượt −1, −0,5, 0, +0,5 và +1. Khi khách sửa đánh giá, chỉ mức sao hiện tại được tính.

Khách vãng lai có thể xem sản phẩm. Những lượt xem hợp lệ của họ vẫn góp vào điểm phổ biến toàn cửa hàng. Lịch sử cá nhân bắt đầu khi khách mở chi tiết bằng tài khoản đăng nhập. Gợi ý, giỏ hàng và đặt COD yêu cầu đăng nhập.

## Cách tính điểm

- Lượt xem hợp lệ cộng 1 điểm. Cùng tài khoản và cùng mẫu chỉ được cộng một lần trong 30 phút trên các thiết bị. Khách vãng lai dùng mã trình duyệt để chống đếm lặp. Nếu khách xem trước khi đăng nhập rồi mở lại cùng mẫu trong khoảng đó, hệ thống ghi lịch sử cho tài khoản và giữ một lượt xem.
- Đặt COD cộng 1 điểm cho mỗi mẫu trong đơn. Đơn hủy trước giao và đơn giao thất bại giữ điểm. Khi có yêu cầu trả hàng hợp lệ sau giao thành công, hệ thống loại phần điểm còn lại của đơn. Nếu shop từ chối, đơn được tính lại theo tháng phát sinh. Các bước duyệt, kiểm nhận và hoàn tiền giữ nguyên kết quả đã tính.
- Từ 0 giờ ngày 1 theo giờ Việt Nam, mỗi điểm cũ còn 25% giá trị của tháng trước. Ví dụ, 1 điểm còn 0,25 sau một lần chuyển tháng và 0,0625 sau hai lần. Điểm được tính từ tháng phát sinh nên việc chuyển tháng không cần cron.
- Mọi sản phẩm bắt đầu ở 0 điểm khi áp dụng `008_recommendations`. Đơn tạo trước mốc này giữ nguyên dữ liệu nghiệp vụ và nằm ngoài phép tính xếp hạng.

## Thử trên localhost

Dùng cấu hình live trỏ tới Supabase thử nghiệm đã được duyệt cập nhật. Chạy `npm ci`, áp dụng `npm run db:migrate` trên database thử nghiệm rồi chạy `npm run dev`. Có thể giữ nguyên `.env` nếu đã trỏ tới đúng database thử nghiệm. Dùng `GET /api/ready` để xác nhận ứng dụng truy cập được migration 009.

1. Dùng một tài khoản khách mới. Xem kệ **Gợi ý cho bạn** trên trang chủ và kiểm tra gợi ý toàn cửa hàng.
2. Mở vài sản phẩm cùng danh mục. Kiểm tra danh sách vẫn giữ thứ tự khi tải lại tab.
3. Chuyển sang một tab khác, rồi quay lại tab Góc Máy. Kiểm tra hệ thống đề xuất các mẫu cùng danh mục đã xem. Đối chiếu giá, tồn và các mẫu đã xem.
4. Đăng xuất và mở sản phẩm. Kiểm tra catalogue vẫn hoạt động và trang chủ ẩn kệ gợi ý và thanh điều hướng ẩn giỏ hàng.

## Thống kê trên danh sách sản phẩm và tìm kiếm

Thẻ sản phẩm hiển thị điểm sao trung bình, số đánh giá và số món đã bán trong 30 ngày gần nhất. Một đánh giá thuộc kỳ theo thời điểm tạo. Nếu khách sửa đánh giá, dùng số sao hiện tại. Số món bán tính theo ngày giao thành công và trừ số lượng shop đã kiểm nhận trả. Đơn đang giao, đơn hủy và đơn giao thất bại nằm ngoài số liệu.

Khi nhập từ khóa, thứ tự mặc định là **Phù hợp nhất**. Hệ thống xếp kết quả khớp tên hoặc SKU đầy đủ trước, ưu tiên tiếp kết quả khớp nguyên từ rồi đến khớp một phần. Trong mỗi nhóm, điểm xếp hạng kết hợp điểm sao và số món bán. Điểm sao được tính với trọng số tương đương năm đánh giá ở mức 3,5 sao. Doanh số đóng góp thêm tối đa 0,35 điểm. Số đánh giá, số món bán, ngày tạo và ID phân thứ tự khi bằng điểm. Khách có thể chọn sắp xếp theo giá, tên hoặc ngày thêm.

Chọn **Bán chạy** để xếp sản phẩm theo số món bán trong 30 ngày, từ cao xuống thấp, trong danh sách đang lọc hoặc tìm kiếm. Nếu số bán bằng nhau, sản phẩm mới hơn đứng trước. Hệ thống sắp xếp trước khi phân trang.

## Dữ liệu mẫu trên Render

Bản Render hiển thị số sao, nội dung đánh giá và lượt bán mô phỏng từ 183 đơn. Chân trang ghi rõ đây là webshop đồ án có dữ liệu minh họa. Thêm tham số `demo=false` vào URL để xem đánh giá và lượt bán từ cơ sở dữ liệu. Dữ liệu mẫu được đọc từ mã ứng dụng và chỉ dùng trong danh sách sản phẩm, kết quả tìm kiếm và phần đánh giá của trang chi tiết. Đặt `CATALOGUE_DEMO=false` trên Render để tắt mục này.
