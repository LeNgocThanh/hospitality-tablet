# Staff Inbox và Hospitality Staff App

## Mục tiêu

`Staff Inbox` là luồng vận hành cho nhân viên xử lý yêu cầu dịch vụ, food-order, laundry và transport theo quyền, khách sạn và bộ phận.

Hiện hệ thống có hai giao diện:

- `hospitality-admin` trang `/staff-inbox`: dùng cho quản trị hoặc vận hành nội bộ khi vẫn cần nhìn chung trong admin.
- `hospitality-staff`: app riêng nhẹ cho nhân viên, đăng nhập bằng user/JWT, không dùng admin dashboard.

## Staff app riêng

App mới nằm tại:

```txt
hospitality-staff
```

Chạy local:

```bash
pnpm --dir hospitality-staff dev
```

Port mặc định:

```txt
http://localhost:3020
```

Biến môi trường:

```txt
VITE_API_URL=http://localhost:3000
```

Nếu không khai báo `VITE_API_URL`, app tự dùng `http://localhost:3000`.

## Đăng nhập

Staff app dùng hệ thống user/JWT:

```http
POST /v1/auth/login
GET /v1/auth/me
```

Token được lưu local:

```txt
staff_token
staff_refresh_token
```

## Quyền cần có

Để xem inbox:

```txt
service:read
miniapp:food_order:read
miniapp:laundry:read
miniapp:transport:read
```

Chỉ cần có một trong hai quyền trên là có thể mở inbox theo phần dữ liệu được phép xem.

Để đổi trạng thái dịch vụ:

```txt
service:status:update
```

Để đổi trạng thái food-order:

```txt
miniapp:food_order:status:update
```

Để đổi trạng thái laundry:

```txt
miniapp:laundry:status:update
```

Để đổi trạng thái transport/đặt xe:

```txt
miniapp:transport:status:update
```

## Hotel membership và department

Staff app lọc dữ liệu theo hotel membership của user.

Department lấy từ membership:

```txt
membership.departmentKeys
```

Ý nghĩa:

- `all`: được xem toàn bộ bộ phận trong khách sạn đó.
- department cụ thể: chỉ xem các yêu cầu/order thuộc bộ phận tương ứng.

Nếu user có nhiều khách sạn, staff app cho chọn khách sạn.

## API runtime

Staff app dùng nhóm API theo user login:

```http
GET /v1/staff/me/inbox?hotelSlug={slug}&department={department}&statusGroup=active&limit=80
PATCH /v1/staff/me/service-submissions/:id/status
PATCH /v1/staff/me/food-orders/:id/status
PATCH /v1/staff/me/laundry-orders/:id/status
PATCH /v1/staff/me/transport-requests/:id/status
```

API cũ theo `X-API-Key` vẫn tồn tại cho thiết bị staff hoặc integration:

```http
GET /v1/staff/inbox
PATCH /v1/staff/service-submissions/:id/status
PATCH /v1/staff/food-orders/:id/status
PATCH /v1/staff/laundry-orders/:id/status
```

## Dữ liệu hiển thị

Inbox gom bốn loại việc:

- `service_submission`: yêu cầu dịch vụ của khách.
- `food_order`: order từ mini-app đặt món.
- `laundry_order`: order từ mini-app giặt là.
- `transport_request`: yêu cầu đặt xe/đưa đón từ mini-app transport.

Mỗi item hiển thị:

- tiêu đề việc.
- loại việc.
- trạng thái hiện tại.
- SLA nếu có: bình thường, sắp tới hạn, quá hạn.
- nguồn tablet/API key.
- session.
- ghi chú xử lý khi đổi trạng thái.

Với food-order, app hiển thị thêm danh sách món đã gọi nếu backend trả về `raw.items`.

Với laundry, app hiển thị thêm danh sách đồ giặt nếu backend trả về `raw.lines` hoặc dữ liệu đã map tương đương.

Với transport, app hiển thị thêm thông tin khách, phòng, pickup/dropoff, giờ đón, chuyến bay, số khách/hành lý, nhà xe, tài xế, biển số và giá báo khách nếu có.

Với transport, staff app có panel điều phối để chọn nhà xe, xem/copy contact, nhập tài xế/biển số, giá nhà xe, giá báo khách và ghi chú nội bộ.

Transport dùng Status Catalog domain `transport_request` để lấy danh sách trạng thái tiếp theo hợp lệ. Khi khách đã xác nhận giá, staff vẫn có thể cập nhật điều phối/tài xế nhưng không được sửa giá đã báo.

## Việc của tôi và nhận việc

Staff app có ba view nhanh:

- `Tất cả`: toàn bộ việc user được phép nhìn theo hotel/department/status.
- `Việc của tôi`: các service submission hoặc mini-app activity đã được assign cho user đang đăng nhập.
- `Chưa nhận`: các service submission chưa có `assignedUserId`, kèm mini-app activity dạng hàng đợi bộ phận.

Với service submission hoặc mini-app activity chưa có người nhận, nhân viên có thể bấm:

```txt
Nhận việc
```

App gọi:

```http
PATCH /v1/staff/me/service-submissions/:id/assignment
```

Payload gồm:

```json
{
  "hotelSlug": "{slug}",
  "assignedUserId": "{currentUserId}",
  "assignedUserName": "{username/email}",
  "note": "Nhận việc"
}
```

Với mini-app, thao tác nhận việc cập nhật metadata assignment trên order để item chuyển sang `Việc của tôi` và `/supervisor` tính đúng workload.

## Notification

Staff app hiển thị chuông notification:

```http
GET /v1/notifications/unread-count
GET /v1/notifications
PATCH /v1/notifications/:id/read
PATCH /v1/notifications/:id/archive
POST /v1/notifications/mark-all-read
```

Notification vẫn do backend tạo từ:

- service submitted/status/SLA escalation.
- food-order submitted/status/payment.
- laundry submitted/status/payment.
- rule cấu hình trong `/notifications`.

Trong staff app, notification center hỗ trợ:

- xem nhanh 5 thông báo chưa đọc mới nhất.
- đánh dấu từng thông báo là đã đọc.
- lưu trữ từng thông báo.
- đánh dấu tất cả là đã đọc theo khách sạn đang chọn.
- bấm notification để focus về đúng việc nếu notification có `sourceId`, `submissionId` hoặc `orderId`.
- polling nhẹ mỗi 15 giây để cập nhật danh sách việc và thông báo.
- bật browser notification nếu trình duyệt cho phép.

## Sổ tay nội bộ

Staff app có màn `Sổ tay` riêng, tách khỏi màn `Việc cần làm` để nhân viên không bị ngợp khi xử lý việc hằng ngày.

Sổ tay dùng Internal RAG Q&A assistant:

```http
POST /v1/internal-rag/answer
```

Payload search của sổ tay dùng phạm vi chung:

```json
{
  "hotelId": "all",
  "query": "{câu hỏi}",
  "lang": "vi"
}
```

Ý nghĩa:

- Chỉ lấy tài liệu Internal RAG được đánh dấu dùng chung `hotel_scope=all`.
- Không gửi `department`, nên chỉ lấy tài liệu dùng chung cho tất cả bộ phận.
- Backend search Internal RAG trước, sau đó LLM tóm tắt câu trả lời chỉ từ chunks tìm được.
- Nếu không có chunks phù hợp, hệ thống báo chưa đủ dữ liệu nội bộ và không để LLM tự đoán.
- Staff app hiển thị câu trả lời tóm tắt trước, nguồn tham chiếu/chunks bên dưới để nhân viên kiểm chứng.
- Playbook vẫn hiển thị trong từng card việc khi service có cấu hình playbook.
- Sổ tay là nơi tra cứu chủ động, không tự chen vào luồng xử lý việc.

## Lọc nhanh và lịch sử cá nhân

Staff app có các bộ lọc nhanh:

- `Tất cả`
- `Việc của tôi`
- `Chưa nhận`
- `Quá hạn`
- `Sắp hạn`
- `Lịch sử của tôi`

`Lịch sử của tôi` chuyển nhanh sang nhóm trạng thái đã kết thúc và chỉ hiển thị các việc đã assign cho user hiện tại.

`Quá hạn` và `Sắp hạn` ưu tiên nhóm đang xử lý để nhân viên thấy ngay việc cần phản hồi.

## Hồ sơ cá nhân

Staff app có modal hồ sơ cá nhân:

```http
GET /v1/auth/profile
PATCH /v1/auth/profile
PATCH /v1/auth/profile/password
```

Nhân viên có thể:

- cập nhật tên hiển thị.
- cập nhật email/số điện thoại.
- cập nhật avatar URL.
- cập nhật Telegram chat ID/username.
- cập nhật Zalo user ID/số Zalo.
- cập nhật Facebook ID/Messenger ID/profile URL.
- chọn kênh thông báo ưu tiên với nhãn tiếng Việt: Tự động, Telegram, Zalo, Facebook, Email, SĐT/SMS.
- bật/tắt nhận notification.
- đổi mật khẩu.
- đăng xuất ngay trong modal hồ sơ.

Phần này giữ trong staff app vì là thao tác cá nhân, không phải cấu hình hệ thống.

## Mobile layout

Staff app ưu tiên mobile-first:

- header tự xếp dọc trên màn nhỏ.
- nút profile/logout dễ bấm bằng ngón tay.
- filter nhanh có thể cuộn ngang.
- card việc giữ action chính ở cuối để nhân viên thao tác nhanh.

## Audit

Khi user đổi trạng thái:

- ServiceSubmission ghi event vào `service_submission_events`.
- FoodOrder ghi log vào `food_order_status_logs`.
- LaundryOrder ghi log vào `laundry_status_logs`.
- Actor là user/JWT, không còn chỉ là API key.

API key actor vẫn được giữ cho các luồng tablet, food-order public và thiết bị staff không đăng nhập.

## Nguyên tắc vận hành

- Staff app là nơi nhân viên xử lý việc hằng ngày.
- Admin `/staff-inbox` vẫn giữ để quản trị kiểm tra tổng quát.
- Không đưa CRUD cấu hình phức tạp vào staff app.
- Phân quyền xem/cập nhật dựa trên permission.
- Phân tuyến dữ liệu theo department trong hotel membership.
