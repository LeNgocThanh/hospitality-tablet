# PMS Integration Spec

Tài liệu này quy hoạch hướng tích hợp PMS từ hệ thống bên ngoài như app đặt phòng, channel manager hoặc phần mềm quản lý khách sạn không thuộc platform của mình.

## 1. Mục tiêu

PMS không thay thế các module hiện có. PMS là nguồn dữ liệu bổ sung để platform hiểu đúng ngữ cảnh lưu trú:

- Phòng nào đang có khách.
- Khách nào đang ở phòng đó.
- Booking/stay đang ở trạng thái nào.
- Ngày check-in/check-out, số khách, ngôn ngữ, ghi chú đặc biệt.
- Có thể ghi nhận phí phát sinh về phòng nếu PMS hỗ trợ.

Nếu PMS không có hoặc lỗi, hệ thống vẫn chạy theo API key/tablet/session như hiện tại.

## 2. Nguyên tắc thiết kế

- PMS là optional integration, không được làm tablet/service/mini-app phụ thuộc cứng.
- Backend cần có module riêng `pms` để gom connector, sync, mapping và log.
- Mỗi PMS/app đặt phòng bên ngoài đi qua một adapter/provider riêng.
- Nội bộ chỉ dùng interface chung, không để các màn hình gọi trực tiếp schema riêng của PMS.
- Dữ liệu lấy từ PMS cần lưu snapshot vừa đủ để bot/form/report không bị thay đổi ngược khi PMS đổi dữ liệu.
- Dữ liệu nhạy cảm của khách cần hạn chế lưu dư thừa; ưu tiên lưu external ref và các trường phục vụ vận hành.

## 3. Phạm vi dữ liệu

### 3.1 Booking

Thông tin đặt phòng trước hoặc trong thời gian lưu trú:

- `externalBookingId`
- `bookingCode`
- `status`: booked, checked_in, checked_out, cancelled, no_show
- `hotelId`
- `roomNumber`
- `guestName`
- `guestPhone`
- `guestEmail`
- `guestLanguage`
- `arrivalDate`
- `departureDate`
- `adultCount`, `childCount`
- `specialRequests`
- `rawSnapshot`

### 3.2 Guest stay

Thông tin kỳ lưu trú đang hoạt động:

- `externalStayId`
- `bookingCode`
- `hotelId`
- `roomNumber`
- `guestName`
- `guestLanguage`
- `checkInAt`
- `checkOutAt`
- `status`
- `preferences`
- `vipLevel`
- `rawSnapshot`

### 3.3 Room status

Trạng thái phòng nếu PMS hỗ trợ:

- `roomNumber`
- `occupancyStatus`: vacant, occupied, reserved
- `housekeepingStatus`: clean, dirty, inspected, out_of_order
- `maintenanceStatus`
- `updatedAt`

### 3.4 Charges/Folio

Nếu PMS hỗ trợ ghi phí về phòng:

- `externalFolioId`
- `targetType`: food_order, laundry_order, transport_request, service_submission
- `targetId`
- `amount`
- `currency`
- `description`
- `status`: pending, posted, failed, reversed
- `postedAt`
- `failureReason`

## 4. DB đề xuất

### 4.1 `pms_connections`

Cấu hình kết nối PMS theo khách sạn.

- `id`
- `hotelId`
- `provider`: custom_api, cloudbeds, opera, ezcloud, other
- `enabled`
- `baseUrl`
- `authType`: api_key, bearer, basic, oauth2, webhook_secret
- `credentialsEncrypted`
- `syncMode`: webhook, polling, manual
- `fieldMapping`
- `settings`
- `lastSyncAt`
- `createdAt`, `updatedAt`

### 4.2 `pms_guest_stays`

Snapshot kỳ lưu trú đang hoặc đã biết.

- `id`
- `hotelId`
- `externalStayId`
- `externalBookingId`
- `bookingCode`
- `roomNumber`
- `guestName`
- `guestPhone`
- `guestEmail`
- `guestLanguage`
- `checkInAt`
- `checkOutAt`
- `status`
- `preferences`
- `rawSnapshot`
- `lastSyncedAt`
- `createdAt`, `updatedAt`

Index nên có:

- `hotelId + roomNumber + status`
- `hotelId + externalStayId`
- `hotelId + bookingCode`

### 4.3 `pms_sync_logs`

Log sync/test/webhook để debug.

- `id`
- `hotelId`
- `connectionId`
- `direction`: inbound, outbound
- `eventType`
- `success`
- `statusCode`
- `message`
- `requestSnapshot`
- `responseSnapshot`
- `createdAt`

### 4.4 `pms_charge_posts`

Theo dõi việc ghi phí phát sinh về PMS.

- `id`
- `hotelId`
- `connectionId`
- `stayId`
- `roomNumber`
- `targetType`
- `targetId`
- `amount`
- `currency`
- `description`
- `status`
- `externalChargeId`
- `failureReason`
- `rawSnapshot`
- `createdAt`, `updatedAt`

## 5. Provider contract

Backend nên có interface chung:

```ts
export interface PmsProvider {
  testConnection(connection: PmsConnection): Promise<PmsTestResult>;
  searchBookings(connection: PmsConnection, query: PmsBookingQuery): Promise<PmsBooking[]>;
  getActiveStayByRoom(connection: PmsConnection, roomNumber: string): Promise<PmsGuestStay | null>;
  getActiveStayByGuest(connection: PmsConnection, query: PmsGuestQuery): Promise<PmsGuestStay | null>;
  syncBookings(connection: PmsConnection, query?: PmsSyncQuery): Promise<PmsSyncResult>;
  postChargeToRoom(connection: PmsConnection, payload: PmsChargePayload): Promise<PmsChargeResult>;
  getRoomStatus?(connection: PmsConnection, roomNumber: string): Promise<PmsRoomStatus | null>;
}
```

Provider đầu tiên nên là `custom_api` để dễ nối với app đặt phòng riêng.

## 6. API đề xuất

### 6.1 Admin cấu hình

- `GET /v1/admin/hotels/:slug/pms/connection`
- `PUT /v1/admin/hotels/:slug/pms/connection`
- `POST /v1/admin/hotels/:slug/pms/test`
- `POST /v1/admin/hotels/:slug/pms/sync`
- `GET /v1/admin/hotels/:slug/pms/sync-logs`
- `GET /v1/admin/hotels/:slug/pms/stays`

### 6.2 Nội bộ cho tablet/bot/service

- `GET /v1/hotel/pms/context?roomNumber=...`
- `GET /v1/admin/hotels/:slug/pms/stays/active?roomNumber=...`
- `POST /v1/admin/hotels/:slug/pms/post-charge`

API tablet vẫn dùng `X-API-Key`. Nếu API key có `roomNumber`, backend có thể tự resolve PMS context.

### 6.3 Webhook inbound

- `POST /v1/pms/webhooks/:connectionId`

Webhook cần xác thực bằng secret riêng của connection.

## 7. Custom API contract cho PMS ngoài

Nếu app đặt phòng bên ngoài do mình hoặc đối tác cung cấp, nên quy định tối thiểu:

### 7.1 Lấy stay theo phòng

```http
GET /api/pms/stays/active?hotelId=...&roomNumber=...
Authorization: Bearer <token>
```

Response:

```json
{
  "externalStayId": "stay_123",
  "externalBookingId": "booking_456",
  "bookingCode": "BK-2026-0001",
  "roomNumber": "302",
  "guestName": "Nguyen Van A",
  "guestPhone": "+849...",
  "guestEmail": "guest@example.com",
  "guestLanguage": "vi",
  "checkInAt": "2026-08-10T07:00:00.000Z",
  "checkOutAt": "2026-08-12T05:00:00.000Z",
  "status": "checked_in",
  "preferences": {
    "bedType": "king",
    "notes": "Late checkout requested"
  }
}
```

### 7.2 Sync bookings/stays

```http
GET /api/pms/stays?hotelId=...&from=...&to=...
```

### 7.3 Ghi charge về phòng

```http
POST /api/pms/charges
```

Payload:

```json
{
  "hotelId": "la-passion-premium-cau-go-hotel",
  "roomNumber": "302",
  "externalStayId": "stay_123",
  "targetType": "food_order",
  "targetId": "order_uuid",
  "amount": 120000,
  "currency": "VND",
  "description": "Food order FO-123"
}
```

## 8. Luồng sử dụng trong platform

### 8.1 Tablet context

```txt
Tablet gọi chat/service/mini-app
→ API key có hotelId + roomNumber
→ Backend tìm PMS active stay theo roomNumber
→ Nếu có: inject guestName/language/checkOut/preferences vào context
→ Nếu không có: fallback room context từ API key
```

### 8.2 Auto-fill form dịch vụ

```txt
Service form có field role guest_name/room_number/phone/language
→ Backend/tablet lấy PMS stay context
→ Pre-fill cho khách
→ Khách vẫn có thể sửa nếu cần
```

### 8.3 Post charge to room

```txt
Food-order/laundry/transport/service có phí
→ Nếu hotel bật PMS charge posting
→ Backend tạo pms_charge_posts pending
→ Gọi PMS provider postChargeToRoom
→ Thành công: status posted
→ Lỗi: status failed, staff vẫn xử lý manual
```

## 9. Admin UI đề xuất

Trong hotel settings thêm nhóm `PMS Integration`:

- Bật/tắt PMS.
- Chọn provider.
- Nhập URL/token/secret.
- Chọn sync mode.
- Test connection.
- Sync thủ công.
- Xem active stays.
- Xem sync logs.
- Bật/tắt `Use PMS context for tablet`.
- Bật/tắt `Allow post charges to room`.

Các ô mapping nên dùng key/value UI thay vì bắt nhập JSON thô.

## 10. Quyền và bảo mật

Permission đề xuất:

- `pms:read`
- `pms:configure`
- `pms:sync`
- `pms:post_charge`
- `pms:view_logs`

Bảo mật:

- Token/secret PMS phải mã hóa hoặc ít nhất không trả raw credentials về FE.
- Webhook PMS phải có secret/signature.
- Log không nên lưu thừa PII nhạy cảm nếu không cần.
- Mọi thao tác post charge cần audit actor.

## 11. Roadmap triển khai

### Giai đoạn 1

- Tạo module `pms`.
- Tạo DB connection/stay/sync log.
- Làm provider `custom_api`.
- Admin UI cấu hình/test/sync.
- Tablet/LLM context đọc active stay theo room.

### Giai đoạn 2

- Auto-fill form service/mini-app từ PMS stay.
- Sync webhook/polling ổn định.
- Hiển thị guest stay trong guest inbox/journey.

### Giai đoạn 3

- Post charge to room cho food-order/laundry/transport.
- Đối soát lỗi post charge.
- Bổ sung provider cụ thể theo PMS thực tế.

