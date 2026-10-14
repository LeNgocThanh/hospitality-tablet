# Transport / Airport Transfer Mini App

Mini app `transport` phục vụ nhu cầu đặt xe theo mô hình concierge: khách sạn nhận yêu cầu, gọi hộ nhà xe/đối tác quen, báo giá linh hoạt và cập nhật trạng thái cho khách.

## Thành phần

- Backend module: `hospitality-voice-bot/libs/transport`.
- Guest API: `/v1/transport/catalog`, `/v1/transport/requests`.
- Admin API: `/v1/admin/hotels/:slug/transport/*`.
- Admin UI: `/transport`.
- Mini app UI: `hospitality-transport`, chạy dev mặc định ở `http://localhost:5178`.
- Mini App Catalog key: `transport`.
- App đã bám Mini App Protocol: đọc launch context chuẩn, ưu tiên `miniAppToken`, gửi `postMessage` chuẩn và map về activity feed.

## Dữ liệu chính

- `transport_partners`: nhà xe/đối tác quen của khách sạn, có contact và tag loại xe.
- `transport_requests`: yêu cầu đặt xe/đưa đón của khách.
- `transport_request_events`: timeline đổi trạng thái, thanh toán và note xử lý.

## Loại yêu cầu

- `airport_pickup`: đón sân bay.
- `airport_dropoff`: tiễn sân bay.
- `point_transfer`: đi từ khách sạn tới một điểm hoặc ngược lại.
- `hourly_rental`: thuê xe theo giờ.
- `daily_rental`: thuê xe theo ngày.
- `custom`: yêu cầu khác.

## Luồng khách

```txt
Khách mở mini app Transport
→ Điền tên, liên hệ, điểm đón/trả, giờ, chuyến bay nếu có
→ Backend tạo transport_request trạng thái submitted
→ Mini app gửi postMessage transport_request.submitted
→ Tablet refresh Yêu cầu của bạn
→ Khách có thể hủy khi yêu cầu còn submitted/checking/quote_pending/quoted/quote_rejected
```

## Launch context

`hospitality-transport` đọc các query chuẩn từ host:

- `apiUrl`
- `apiKey` hoặc `xApiKey`
- `hotelId`
- `sessionId`
- `lang`
- `roomNumber`
- `tableCode`
- `source`
- `sourceTabletLabel`
- `miniAppToken`, `miniAppTokenType`, `miniAppTokenExpiresIn`

Khi có `miniAppToken`, app ưu tiên gọi API bằng:

```http
Authorization: Bearer <miniAppToken>
```

Nếu không có token, app fallback:

```http
X-API-Key: <tablet-api-key>
```

## Event gửi về host

Transport gửi các event chuẩn:

- `miniapp.ready`: app đã sẵn sàng.
- `transport_request.submitted`: khách gửi yêu cầu đặt xe.
- `transport_request.cancelled`: khách hủy yêu cầu đặt xe.
- `miniapp.error`: lỗi gửi/hủy yêu cầu.

Payload event luôn kèm context cơ bản như `hotelId`, `lang`, `source`, `sourceTabletLabel`, `roomNumber`, `tableCode` và dữ liệu request liên quan.

## Lịch sử trên mini app

Tab `Lịch sử` của `hospitality-transport` hiển thị lại nội dung chính khách đã gửi để khách dễ kiểm tra:

- Loại yêu cầu: đón sân bay, tiễn sân bay, đi điểm bất kỳ, thuê theo giờ, thuê theo ngày hoặc yêu cầu khác.
- Thông tin khách: tên, số liên hệ, phương thức liên hệ và phòng nếu có.
- Lộ trình: điểm đón, điểm trả.
- Thời gian: giờ đón, số hiệu chuyến bay và giờ bay nếu có.
- Số khách, số hành lý, loại xe mong muốn, thời lượng thuê và ghi chú.
- Giá hiển thị là `Giá báo khách` trước khi khách xác nhận; từ `guest_confirmed` trở đi đổi nhãn thành `Chi phí` để tránh cảm giác giá còn có thể thay đổi.

## Luồng vận hành admin

- Tab `Yêu cầu`: xem yêu cầu, đổi trạng thái, gán nhà xe, nhập tài xế/biển số, giá vốn, giá báo khách và ghi chú nội bộ.
- Sau khi khách đã xác nhận giá, hệ thống khóa sửa `partnerPrice` và `guestPrice` để tránh lệch thỏa thuận.
- Tab `Nhà xe`: CRUD nhà xe/đối tác quen; nếu nhà xe đã có request thì xóa sẽ chuyển sang ẩn.
- Tab `Báo cáo`: tổng số yêu cầu, hoàn tất, hủy, tổng giá đã báo khách và tổng đã thanh toán.

## Luồng vận hành staff

- `transport_request` đã được gom vào `/v1/staff/me/inbox` cho user có quyền `miniapp:transport:read`.
- Staff thuộc `frontdesk`, `bell`, `concierge` hoặc `all` có thể nhìn thấy yêu cầu đặt xe.
- Staff bấm `Nhận việc` khi request còn `submitted`; backend chuyển trạng thái sang `checking` và lưu người xử lý vào `metadata.assignedUserId`.
- Staff có quyền `miniapp:transport:status:update` có thể đổi trạng thái qua `PATCH /v1/staff/me/transport-requests/:id/status`.
- Staff app hiển thị thông tin khách, phòng, pickup/dropoff, giờ đón, chuyến bay, số khách/hành lý, nhà xe, tài xế, biển số và giá báo khách nếu có.
- Staff app có panel `Điều phối & báo giá`: chọn nhà xe từ danh sách partner, xem/copy contact, nhập tài xế, biển số, giá nhà xe, giá báo khách và ghi chú nội bộ.
- Staff app lấy workflow từ Status Catalog domain `transport_request`, nên dropdown chỉ gợi ý các trạng thái tiếp theo hợp lệ.
- API staff liên quan:

```http
GET /v1/staff/me/transport/partners?hotelSlug={slug}
PATCH /v1/staff/me/transport-requests/:id
PATCH /v1/staff/me/transport-requests/:id/status
```

## Trạng thái

- `submitted`: mới gửi.
- `checking`: lễ tân/concierge đang kiểm tra.
- `quote_pending`: chờ nhà xe báo giá.
- `quoted`: đã báo giá cho khách.
- `quote_rejected`: khách chưa đồng ý giá; staff có thể hủy hoặc quay lại `quote_pending` để deal lại nhà xe cũ/tìm nhà xe khác và báo giá lại.
- `guest_confirmed`: khách xác nhận.
- `partner_confirmed`: nhà xe xác nhận.
- `scheduled`: đã lên lịch.
- `in_progress`: đang phục vụ.
- `completed`: hoàn tất.
- `cancelled`: đã hủy.
- `no_show`: khách không đến.

Workflow hiện lưu trong bảng `status_catalogs` với `domain='transport_request'`. Trường `metadata.allowedTo` quyết định trạng thái tiếp theo hợp lệ. Mặc định:

```txt
submitted → checking/cancelled
checking → quote_pending/quoted/cancelled
quote_pending → quoted/cancelled
quoted → guest_confirmed/quote_rejected/quote_pending/cancelled
quote_rejected → quote_pending/cancelled
guest_confirmed → partner_confirmed/cancelled
partner_confirmed → scheduled/cancelled
scheduled → in_progress/completed/cancelled/no_show
in_progress → completed/cancelled/no_show
completed/cancelled/no_show → trạng thái cuối
```

Mọi lần đổi trạng thái, cập nhật báo giá/điều phối và thanh toán đều ghi vào `transport_request_events` với actor để truy vết ai thao tác.

## Quyền

- Guest/tablet: `miniapp:transport:create`, `miniapp:transport:read`.
- Staff/frontdesk: `miniapp:transport:read`, `miniapp:transport:status:update`, `miniapp:transport:payment:update`.
- Admin: `miniapp:transport:manage`, `miniapp:transport:payment:update`.

## Trigger chat

Catalog mặc định có keyword: `đặt xe`, `đưa đón sân bay`, `taxi`, `airport transfer`, `transfer`, `book car`, `car rental`, `thuê xe`.

Khi khách chat đúng trigger, bot gợi ý CTA `miniapp://transport`. Tablet mở mini app theo URL từ Mini App Catalog.

## Lưu ý mở rộng

- Giai đoạn này chưa quản lý đội xe nội bộ, tài xế cố định, lịch tài nguyên hoặc giá tự động.
- Sau này có thể nối payment/VietQR, notification riêng cho concierge, SLA báo giá và bảng đối tác theo tuyến/loại xe.
