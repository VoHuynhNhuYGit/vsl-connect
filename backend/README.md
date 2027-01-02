# Backend VSL Connect

Backend nền tảng dùng FastAPI, SQLAlchemy, MySQL và Alembic. Migration đầu tiên tạo bảng người dùng, khóa học, bài học, ký hiệu, ghi danh, tiến độ, bài kiểm tra và lịch ôn. Video và phụ đề được lưu dưới dạng đường dẫn, không lưu tệp trong MySQL. Chưa có dữ liệu mẫu.

Có thể chạy toàn bộ dự án bằng Docker Compose theo [hướng dẫn trong README chính](../README.md#chạy-bằng-docker-compose).

## Chạy trên Windows với PowerShell

Cần Python 3.10 trở lên và một MySQL đang chạy. Tạo một database **trống** với charset `utf8mb4` và một tài khoản MySQL có quyền tạo bảng trong database đó. Không dùng migration này trên database hiện có các bảng cùng tên nếu chưa kiểm tra và sao lưu.

Từ thư mục gốc dự án:

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r backend\requirements-dev.txt
cd backend
$env:DATABASE_URL = 'mysql+pymysql://<user>:<password>@localhost:3306/<database>?charset=utf8mb4'
..\.venv\Scripts\python -m alembic upgrade head
..\.venv\Scripts\python -m uvicorn app.main:app --reload
```

Thay các giá trị trong ngoặc nhọn bằng thông tin MySQL thực tế; mã hóa URL cho các ký tự đặc biệt trong tên hoặc mật khẩu. `backend/.env.example` chỉ là mẫu: ứng dụng đọc biến môi trường, không tự tải tệp `.env`. Không đưa mật khẩu thật vào Git. MySQL phải được cấu hình múi giờ UTC; `DATETIME` không lưu múi giờ nên các giá trị phải được chuẩn hóa về UTC trước khi ghi.

API tài liệu tại `http://127.0.0.1:8000/docs`. Kiểm tra tiến trình qua `GET /health`, kiểm tra kết nối cơ sở dữ liệu qua `GET /health/ready`.

API công khai hiện có:

- `GET /api/v1/courses`, `GET /api/v1/courses/{slug}` và `GET /api/v1/courses/{slug}/lessons`.
- `GET /api/v1/signs` và `GET /api/v1/signs/{id}`. Danh sách hỗ trợ `q` và `region`.
- Các danh sách hỗ trợ `limit` (1–100, mặc định 20) và `offset` (mặc định 0). Chỉ nội dung đã xuất bản được trả về; một bài học còn cần khóa học tương ứng được xuất bản.

## Nhận diện một ký hiệu từ video

Với mô hình Hands 126, `POST /api/v1/gesture/predict/video` và `POST /api/v1/gesture/video/predict` nhận tệp trong trường `video_file`. Khi thấy hai tay, backend đặt tay có tọa độ X cổ tay lớn hơn vào 63 giá trị đầu. Nếu cả clip chỉ thấy một tay tại mỗi thời điểm, vị trí trung bình của cổ tay quyết định thứ tự cho cả clip. Cách xếp này có thể đổi chỗ hai tay khi chúng bắt chéo.

Backend yêu cầu ít nhất 6 khung hình thực sự có tay, bỏ phần trống đầu và cuối, rồi lấy mẫu một lần về 60 bước. Backend chỉ nội suy khoảng mất toàn bộ tay dài tối đa 4 khung khi các vị trí tay hiện diện ở hai đầu khoảng trống trùng nhau. Các bước này chỉ áp dụng cho video tải lên. Camera và chuỗi tọa độ gửi tới `/predict` vẫn giữ quy ước tay của bên gửi.

Khi kiểm tra thay đổi nhận diện, hãy so sánh cùng các tệp video có nhãn đúng qua API tải lên. Thử thêm clip có khoảng nghỉ và động tác bắt chéo tay. Kiểm thử chỉ dùng tọa độ có sẵn không đánh giá được việc phát hiện tay trong ảnh.

### Lịch sử luyện bằng camera

Chạy `python -m alembic upgrade head` trong `backend/` với môi trường đã cấu hình. Revision `p26h_camera_results` thêm bảng `camera_results`, không thay đổi lịch sử trò chơi. Không có dữ liệu để khôi phục các lần nhận diện trước khi triển khai.

- `GET /api/v1/gesture/labels` trả về các cặp mã và tên ký hiệu của mô hình hiện tại, loại nhãn không phải ký hiệu.
- `PUT /api/v1/learning/camera-results/{attempt_id}` cần phiên đăng nhập và `X-CSRF-Token`. Mỗi lượt dùng một UUID. Gửi lại cùng UUID trên cùng tài khoản chỉ ghi một lần. Body ví dụ `{"target_id":"1","detected_id":"0"}`. Đặt `target_id` bằng `null` khi luyện tự do. Máy chủ xác thực mã, tra tên và ghi thời gian UTC. Lịch sử không chứa ảnh, video hay tọa độ tay.
- `GET /api/v1/learning/camera-results` trả về `history` của tài khoản hiện tại từ mới đến cũ, `next_before` cho truy vấn trang sau bằng `?before=...`, và `stats` cho toàn bộ lịch sử. Tham số `limit` mặc định 10, tối đa 50.

Trong tab camera, mỗi kết quả được bộ nhận diện chấp nhận sẽ tạo một lượt. Giữ nguyên cùng ký hiệu liên tục không tạo thêm lượt. Kết quả không xác định, video tải lên và phụ đề phòng gọi không được ghi. Khi có mục tiêu, lượt được tính cho ký hiệu đã chọn, kể cả khi AI nhận ra ký hiệu khác. Giao diện tính tỷ lệ `matches / attempts` và xếp từ 80% vào nhóm “Thực hiện tốt”. Lượt tự do (`free`) được đếm riêng theo ký hiệu nhận diện. Đây là thống kê cá nhân dựa trên kết quả do trình duyệt gửi, không dùng để chứng nhận kỹ năng.

## Huy hiệu và hoạt động học tập

Chạy `python -m alembic upgrade head` trước khi dùng phiên bản mới. Revision `q26i_achievements` nối tiếp `p26h_camera_results`, thêm các bảng `learned_signs`, `earned_badges` và `badge_preferences`. API cũ vẫn trả 204 khi lưu thành công. Không hạ revision nếu chưa sao lưu các bảng mới.

Các API sau yêu cầu đăng nhập. Các thao tác ghi cần thêm `X-CSRF-Token`.

- `GET /api/v1/learning/learned-signs` trả về các mã ký hiệu đã học, gộp ký hiệu đánh dấu thủ công và ký hiệu thuộc bài đã hoàn thành. Chỉ tính nội dung đã xuất bản. `PUT /api/v1/learning/learned-signs/{sign_id}` đánh dấu một lần.
- `POST /api/v1/learning/achievements/sync` đồng bộ lịch sử khi mở hồ sơ và trả về huy hiệu, tiến độ, XP, cài đặt cùng lịch hoạt động 365 ngày. Ngày đạt là ngày hệ thống cấp huy hiệu, kể cả khi xét lại dữ liệu trước triển khai. Khi lưu kết quả mới, máy chủ xét mốc liên quan trong cùng giao dịch. Header `X-VSL-Unlocked` chứa tên huy hiệu mới mã hóa URL để hiển thị thông báo.
- `PUT /api/v1/learning/achievements/settings` nhận `{"pinned":["rounds_1"],"share_with_friends":false}`. Chỉ cho ghim tối đa ba huy hiệu khác nhau đã nhận.
- `GET /api/v1/friends/{other_id}/badges` chỉ dành cho bạn bè đã được chấp nhận và không bị chặn. Khi chủ tài khoản bật chia sẻ, bạn bè chỉ thấy mã, tên, hạng và trạng thái ghim của huy hiệu đã đạt. Mặc định danh sách trống.

Mỗi mã huy hiệu chỉ được cấp một lần trên mỗi tài khoản. Hạng Đồng, Bạc, Vàng và Kim cương lần lượt cộng 25, 50, 100 và 200 XP. Bắt đầu từ cấp 1, mỗi 100 XP tăng một cấp. Các mốc camera đếm ký hiệu mục tiêu khác nhau từng khớp ít nhất một lần. Mức thành thạo cần ít nhất 5 lượt với tỷ lệ khớp từ 80%. Luyện tự do chỉ góp vào hoạt động ngày. Kết quả camera và trò chơi do trình duyệt báo về, chỉ phục vụ tự học.

Ngày hoạt động tính theo giờ Việt Nam (UTC+7) từ thời gian lưu UTC. Hệ thống gộp ngày đánh dấu ký hiệu, hoàn thành bài, lưu lượt chơi hoặc nhận diện camera. Chuỗi hiện tại tính đến hôm nay hoặc hôm qua. Kỷ lục dùng toàn bộ lịch sử và huy hiệu không bị thu hồi khi chuỗi ngắt.

## Kiểm thử

Chạy kiểm thử từ thư mục `backend`:

```powershell
..\.venv\Scripts\python -m pytest -q
```

Kiểm thử dùng SQLite tạm thời và áp dụng migration thật. Cần kiểm thử migration và luồng dữ liệu trên MySQL trước khi triển khai. Không dùng `alembic downgrade` với dữ liệu cần giữ: migration đầu tiên khi đảo ngược sẽ xóa các bảng.

Frontend đã kết nối API công khai cho khóa học, bài học của khóa học và từ điển. Hiện chưa có đăng ký, đăng nhập, API ghi/quản trị hay API dữ liệu cá nhân. Cần bổ sung xác thực, phân quyền, quản lý nội dung và cấu hình triển khai trước khi sử dụng với người dùng thật.
