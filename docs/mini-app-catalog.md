# Mini App Catalog

Mini App Catalog là danh mục gốc cho các app nhỏ đi kèm hệ thống, ví dụ `food_order`.

Protocol kỹ thuật chi tiết nằm ở `docs/mini-app-protocol.md`. File này tập trung vào catalog, field cấu hình và quy ước vận hành trong admin/platform.

Migration SQL cho môi trường không dùng TypeORM synchronize nằm ở `docs/mini-app-catalog-v2.sql`.

## Mục tiêu

- Quản lý mini-app thống nhất như service/status/department catalog.
- Cho phép Guest Inbox, Staff Inbox, notification và SLA đọc cấu hình từ một nguồn chung.
- Tránh hardcode riêng từng app khi sau này có thêm app mới.

## Spec chuẩn hóa catalog v2

Catalog mini-app không chỉ là nơi lưu URL iframe. Một app mới muốn cắm chuẩn vào hệ thống cần trả lời được:

- App mở ở đâu và host nào được phép mở.
- App cần context gì từ tablet/admin/staff.
- App tạo ra loại dữ liệu/việc gì.
- Ai được xem, nhận việc, đổi trạng thái và nhận notification.
- Dữ liệu của app được map lên activity, inbox, report và audit như thế nào.

### Nhóm cấu hình bắt buộc

#### Identity

| Field | Ý nghĩa |
| --- | --- |
| `appKey` | Mã duy nhất dạng `snake_case`, ví dụ `spa_booking`. |
| `name` | Tên đa ngôn ngữ để hiển thị. |
| `description` | Mô tả ngắn cho admin/platform. |
| `icon` | Icon hoặc emoji hiển thị. |
| `groupKey` | Nhóm app như `restaurant`, `guest_service`, `operations`, `concierge`. |
| `enabled` | Bật/tắt app ở catalog gốc. |
| `priority` | Thứ tự hiển thị trong UI. |

#### Launch

| Field | Ý nghĩa |
| --- | --- |
| `url` | URL app độc lập, ví dụ `http://localhost:5175`. |
| `route` | Route nội bộ nếu app nằm trong host frontend. |
| `launchMode` | `iframe`, `micro_frontend`, `external`. |
| `allowedOrigins` | Origin được phép nhúng và nhận `postMessage`. |
| `openMode` | Gợi ý UI mở app: `modal`, `full_screen`, `new_tab`, `inline`. |
| `supportsIframe` | App có chạy tốt trong iframe hay không. |

Quy ước:

- App guest nên ưu tiên `iframe` hoặc `full_screen modal` trong tablet.
- App không hỗ trợ iframe phải dùng `external` và cần cảnh báo rõ trong catalog.
- `allowedOrigins` bắt buộc với `iframe`, không dùng wildcard trong production.

#### Trigger và routing

| Field | Ý nghĩa |
| --- | --- |
| `triggerKeywords` | Cụm từ để bot/tablet gợi ý mở app. |
| `intentKeys` | Intent chuẩn nếu sau này matcher dùng LLM/intent classifier. |
| `routingPriority` | Ưu tiên khi trigger trùng service/scenario/RAG. Số nhỏ hơn ưu tiên hơn. |
| `fallbackText` | Câu trả lời khi match app nhưng app đang tắt hoặc thiếu quyền. |

Khuyến nghị:

- Keyword nên là cụm rõ nghĩa như `đặt món`, `đặt xe`, `báo lỗi`, không dùng từ đơn quá rộng.
- Nếu app có dữ liệu realtime/transaction thật, nên ưu tiên trước RAG cùng domain.
- Routing Test Center cần cảnh báo khi keyword của mini-app trùng service/scenario/live API.

#### Context

| Field | Ý nghĩa |
| --- | --- |
| `contextSchema.requires` | Field bắt buộc host phải truyền hoặc token phải có. |
| `contextSchema.optional` | Field app dùng nếu có. |
| `contextSchema.defaults` | Giá trị mặc định nếu host không có context. |
| `contextSchema.roomPolicy` | App có cần phòng/bàn hay không. |

Context chuẩn hiện dùng:

```txt
apiUrl
hotelId
sessionId
lang
roomNumber
tableCode
source
sourceTabletLabel
miniAppToken
miniAppTokenType
miniAppTokenExpiresIn
```

App phải bỏ qua field không dùng, không được lỗi nếu host truyền thừa context.

#### Permission

| Field | Ý nghĩa |
| --- | --- |
| `requiredScopes.guest` | Scope cho API key hoặc mini-app token phía khách. |
| `requiredScopes.staff` | Scope cho staff app. |
| `requiredScopes.admin` | Scope cho admin khách sạn. |
| `requiredScopes.platform` | Scope cho platform admin nếu cần quản lý catalog gốc. |

Namespace bắt buộc:

```txt
miniapp:{appKey}:read
miniapp:{appKey}:create
miniapp:{appKey}:update
miniapp:{appKey}:cancel
miniapp:{appKey}:status:update
miniapp:{appKey}:assign
miniapp:{appKey}:payment:update
miniapp:{appKey}:manage
```

Không tạo namespace chung kiểu `order:*` cho app mới. Nếu app là `spa_booking` thì quyền phải nằm dưới `miniapp:spa_booking:*`.

#### Workflow và status

| Field | Ý nghĩa |
| --- | --- |
| `statusDomain` | Domain trong Status Catalog, ví dụ `transport_request`. |
| `statusWorkflowKey` | Workflow đang áp dụng. |
| `terminalStatuses` | Trạng thái cuối không đổi tiếp trên UI. |
| `cancelableStatuses` | Trạng thái khách hoặc staff còn được hủy. |
| `paymentStatuses` | Nếu app có thanh toán riêng. |

Quy ước:

- App có workflow nghiệp vụ riêng phải có `statusDomain` riêng.
- Thứ tự trạng thái lấy từ Status Catalog, FE không hardcode “trạng thái kế tiếp”.
- Các thao tác đổi trạng thái phải lưu event/audit kèm actor nếu app có staff/admin xử lý.

#### Department và assignment

| Field | Ý nghĩa |
| --- | --- |
| `departmentKey` | Bộ phận chính. |
| `departmentKeys` | Nhiều bộ phận có thể xử lý. |
| `assignmentMode` | `pool`, `manual`, `auto_suggest`, `auto_assign`. |
| `defaultAssigneePolicy` | Quy tắc mặc định khi chưa ai nhận việc. |

Quy ước:

- Không gán department hardcode trong FE.
- Nếu không có `departmentKeys`, việc chỉ xuất hiện ở “tất cả bộ phận” hoặc supervisor.
- `assignmentMode=pool` nghĩa là nhân viên trong bộ phận tự nhận việc.

#### Activity, inbox và report mapping

| Field | Ý nghĩa |
| --- | --- |
| `entityType` | Loại activity chuẩn, ví dụ `miniapp:transport`. |
| `entityIdField` | Field ID trong dữ liệu app. |
| `entityCodeField` | Field mã hiển thị như `orderCode`, `requestCode`. |
| `titleTemplate` | Tiêu đề activity/inbox. |
| `summaryFields` | Các field dùng để tóm tắt. |
| `timeField` | Mốc thời gian chính để sort/filter. |
| `amountField` | Field tiền nếu có. |
| `paymentStatusField` | Field trạng thái thanh toán nếu có. |
| `guestFields` | Field tên khách, phòng, SĐT nếu có. |
| `rawDetailFields` | Field được phép bung chi tiết trong UI. |

Activity chuẩn tối thiểu:

```json
{
  "id": "miniapp:app_key:source_id",
  "sourceId": "uuid",
  "type": "miniapp:app_key",
  "appKey": "app_key",
  "title": "Tiêu đề ngắn",
  "summary": "Tóm tắt dễ đọc",
  "status": "submitted",
  "statusGroup": "active",
  "paymentStatus": "unpaid",
  "sourceApiKeyId": "...",
  "sourceApiKeyLabel": "Tablet sảnh",
  "sessionId": "session-...",
  "department": "frontdesk",
  "departments": ["frontdesk"],
  "createdAt": "2026-08-07T08:00:00.000Z",
  "updatedAt": "2026-08-07T08:05:00.000Z",
  "canCancel": true,
  "raw": {}
}
```

#### SLA và notification

| Field | Ý nghĩa |
| --- | --- |
| `sla.responseDueMin` | Thời gian cần phản hồi. |
| `sla.nextStepDueMinByStatus` | Hạn chuyển bước theo từng trạng thái. |
| `sla.completionDueMin` | Hạn hoàn tất nếu có. |
| `sla.warningBeforeMin` | Cảnh báo trước hạn. |
| `notificationRules` | Rule theo event/status/department/user. |
| `escalationRules` | Rule leo thang nếu quá hạn hoặc chưa nhận việc. |

Quy ước:

- SLA dùng để highlight và report; không làm mất dữ liệu nếu thiếu SLA.
- Rule notification có thể fallback về department nếu chưa có user cụ thể.
- App có severity nên cho phép SLA theo severity.

#### Payment

| Field | Ý nghĩa |
| --- | --- |
| `payment.enabled` | App có thanh toán hay không. |
| `payment.targetType` | Target trong `payment_transactions`, ví dụ `food_order_bill`, `laundry_order`. |
| `payment.supportsVietQR` | Có dùng VietQR không. |
| `payment.manualFallback` | Cho phép xác nhận tay nếu đối soát lỗi. |
| `payment.currency` | Tiền tệ mặc định. |

Quy ước:

- Payment status tách khỏi service/workflow status.
- Nếu app có bill/session, thanh toán nên gắn vào bill/session thay vì từng item lẻ.
- VietQR là optional theo hotel settings/app settings, không bắt buộc mọi app phải dùng.

#### UI metadata

| Field | Ý nghĩa |
| --- | --- |
| `quickActionLabel` | Label nút quick action. |
| `ctaLabel` | Label CTA trong chat/tablet. |
| `emptyText` | Text khi chưa có dữ liệu. |
| `theme` | Màu/icon gợi ý. |
| `displayOrder` | Thứ tự hiển thị trong tablet/admin/staff. |
| `visibility` | Nơi hiển thị: `tablet`, `staff`, `admin`, `platform`. |

Admin không dev không nên nhập JSON thô cho các field trên. Platform Admin `/mini-apps` hiện đã chuyển các phần phổ biến thành form field, dropdown, checkbox, danh sách scope/context/event và key/value repeater.

### Ví dụ catalog app mới

```json
{
  "appKey": "spa_booking",
  "name": { "vi": "Đặt Spa", "en": "Spa Booking" },
  "description": { "vi": "Khách chọn gói spa, giờ mong muốn và gửi yêu cầu đặt lịch." },
  "icon": "spa",
  "groupKey": "guest_service",
  "enabled": true,
  "priority": 30,
  "url": "http://localhost:5180",
  "launchMode": "iframe",
  "allowedOrigins": ["http://localhost:5180"],
  "openMode": "modal",
  "triggerKeywords": ["spa", "massage", "đặt spa", "book spa"],
  "intentKeys": ["spa_booking"],
  "routingPriority": 20,
  "contextSchema": {
    "requires": ["hotelId", "sessionId", "lang"],
    "optional": ["roomNumber", "guestName", "guestPhone"]
  },
  "requiredScopes": {
    "guest": ["miniapp:spa_booking:create", "miniapp:spa_booking:read"],
    "staff": ["miniapp:spa_booking:read", "miniapp:spa_booking:status:update"],
    "admin": ["miniapp:spa_booking:manage"]
  },
  "statusDomain": "spa_booking",
  "statusWorkflowKey": "spa_booking",
  "terminalStatuses": ["completed", "cancelled"],
  "cancelableStatuses": ["submitted"],
  "departmentKeys": ["frontdesk", "spa"],
  "assignmentMode": "pool",
  "inboxMapping": {
    "entityType": "miniapp:spa_booking",
    "entityIdField": "id",
    "entityCodeField": "bookingCode",
    "titleTemplate": "Đặt Spa {{bookingCode}}",
    "summaryFields": ["packageName", "preferredTime", "roomNumber", "guestName"],
    "timeField": "preferredTime",
    "amountField": "total",
    "paymentStatusField": "paymentStatus"
  },
  "sla": {
    "responseDueMin": 10,
    "completionDueMin": 1440,
    "warningBeforeMin": 5
  },
  "payment": {
    "enabled": true,
    "targetType": "spa_booking",
    "supportsVietQR": true,
    "manualFallback": true,
    "currency": "VND"
  },
  "ui": {
    "quickActionLabel": { "vi": "Đặt Spa", "en": "Book Spa" },
    "ctaLabel": { "vi": "Mở đặt Spa", "en": "Open Spa Booking" },
    "visibility": ["tablet", "staff", "admin"]
  }
}
```

### Checklist thêm mini-app mới

1. Tạo `appKey` và namespace permission `miniapp:{appKey}:*`.
2. Tạo Status Catalog domain nếu app có workflow.
3. Khai báo Mini App Catalog theo các nhóm field trên.
4. Tạo backend module/API riêng cho dữ liệu nghiệp vụ.
5. API guest phải nhận `Authorization: Bearer <miniAppToken>` và fallback `X-API-Key`.
6. Frontend mini-app phải đọc runtime context chuẩn.
7. Frontend mini-app phải gửi `postMessage` event submit/cancel/error/status nếu có.
8. Tạo activity adapter map dữ liệu app về Guest Activity Feed.
9. Tạo staff/admin adapter nếu app cần nhân viên xử lý.
10. Tạo report mapping nếu app có SLA, doanh thu, chi phí hoặc workload.
11. Cập nhật docs app riêng và `system-overview.md`.

## Trạng thái hiện tại

Đã có trang `/catalogs` tab `Mini apps`.

Catalog mặc định có `food_order`:

- `appKey`: `food_order`
- `url`: `http://localhost:5175` trong dev local.
- `route`: để trống vì `hospitality-food-order` là app riêng, không phải route nội bộ của admin/tablet.
- `statusDomain`: `food_order`
- `statusWorkflowKey`: `food_order`
- `launchMode`: `iframe`
- `allowedOrigins`: `http://localhost:5175` trong dev local.
- `departmentKey`/`departmentKeys`: thường là `restaurant`.
- `sla`: được Guest Inbox đọc để highlight order cần chú ý.

Catalog mặc định cũng có `laundry`:

- `appKey`: `laundry`
- `url`: `http://localhost:5176` trong dev local.
- `launchMode`: `iframe`
- `groupKey`: `guest_service`
- `departmentKey`/`departmentKeys`: thường là `housekeeping`.
- `triggerKeywords`: `giặt là`, `giặt đồ`, `giặt quần áo`, `laundry`, `wash clothes`.
- `requiredScopes.guest`: `miniapp:laundry:create`, `miniapp:laundry:read`.

Catalog mặc định cũng có `transport`:

- `appKey`: `transport`
- `url`: `http://localhost:5178` trong dev local.
- `launchMode`: `iframe`
- `groupKey`: `guest_service`
- `departmentKey`/`departmentKeys`: thường là `frontdesk`, có thể thêm `bell`.
- `triggerKeywords`: `đặt xe`, `đưa đón sân bay`, `taxi`, `airport transfer`, `transfer`, `book car`, `car rental`, `thuê xe`.
- `requiredScopes.guest`: `miniapp:transport:create`, `miniapp:transport:read`.

Catalog mặc định cũng có `maintenance`:

- `appKey`: `maintenance`
- `url`: `http://localhost:5177` trong dev local.
- `launchMode`: `iframe`
- `groupKey`: `operations`
- `departmentKey`/`departmentKeys`: thường là `maintenance`.
- `triggerKeywords`: `báo lỗi`, `bảo trì`, `hỏng`, `maintenance`, `report issue`.
- `requiredScopes.guest`: `miniapp:maintenance:create`, `miniapp:maintenance:read`.

Entity/seed hiện đã có các field v2 như `openMode`, `supportsIframe`, `intentKeys`, `fallbackText`, `assignmentMode`, `defaultAssigneePolicy`, `terminalStatuses`, `cancelableStatuses`, `paymentStatuses`, `escalationRules`, `payment`, `ui`.

## Trường chính

- `appKey`: mã app duy nhất, ví dụ `food_order`.
- `name`: tên đa ngôn ngữ hiển thị cho admin.
- `description`: mô tả app.
- `icon`: icon hiển thị.
- `route`: route nội bộ nếu app nằm trong cùng frontend.
- `url`: URL app ngoài nếu app chạy riêng.
- `launchMode`: cách mở app, gồm `iframe`, `micro_frontend`, `external`.
- `allowedOrigins`: danh sách origin được phép nhúng/giao tiếp với tablet.
- `groupKey`: nhóm hiển thị, ví dụ `restaurant`, `guest_service`.
- `enabled`: bật/tắt app.
- `priority`: thứ tự ưu tiên.
- `triggerKeywords`: các từ/cụm từ để bot nhận diện và gợi ý mở mini-app trong chat tablet.
- `routingPriority`: thứ tự ưu tiên khi cùng một câu hỏi match nhiều nguồn. Giá trị nhỏ hơn thắng trước; mặc định `1`.
- `statusDomain`: domain trạng thái để gom audit/inbox.
- `statusWorkflowKey`: workflow trạng thái áp dụng.
- `departmentKey`/`departmentKeys`: bộ phận xử lý mặc định.
- `sla`: cấu hình cảnh báo SLA.
- `notificationRules`: rule gửi thông báo.
- `permissions`: scope/quyền liên quan.
- `requiredScopes`: quyền bắt buộc theo vai trò khi app chạy trong tablet/staff/admin.
- `contextSchema`: các dữ liệu host truyền vào app như `hotelId`, `apiKeyId`, `sessionId`, `preferredLang`, `roomNumber`, `tableCode`.
- `eventSchema`: các event app có thể gửi về host như `miniapp.opened`, `food_order.submitted`, `food_order.cancelled`.
- `inboxMapping`: cách map dữ liệu app vào inbox.
- `metadata`: cấu hình bổ sung.

## Cách nhập cấu hình

Admin không cần nhập JSON thô cho các phần thông dụng. Platform Admin `/mini-apps` dùng:

- Dropdown cho `launchMode`, `openMode`, `assignmentMode`, department.
- Checkbox cho bật/tắt app, iframe, payment, VietQR, manual fallback.
- Input list cho `triggerKeywords`, `intentKeys`, scopes, context và event.
- Field riêng cho activity/inbox/report mapping.
- Key/value repeater cho `SLA`, `notificationRules`, `escalationRules`, `metadata`.

JSON chỉ nên còn là fallback nội bộ/backend hoặc cấu hình rất nâng cao mà UI chưa có field riêng.

## SLA food-order

Guest Inbox đang đọc `food_order.sla` để cảnh báo:

- `submitted.responseDueMin`: quá thời gian nhận order.
- `accepted.nextStepDueMin`: quá thời gian chuyển bước tiếp.
- `preparing.nextStepDueMin`: quá thời gian chuẩn bị.
- `ready.nextStepDueMin`: quá thời gian giao/phục vụ.
- `served.paymentReminderMin`: quá thời gian nhắc thanh toán nếu bill chưa paid.

Nếu SLA bị thiếu, Guest Inbox vẫn hiển thị order bình thường nhưng không cảnh báo.

## Trigger trong chat tablet

Mini-app có thể được kích hoạt từ câu chat bằng `triggerKeywords`.

Ví dụ `food_order` nên dùng các cụm rõ nghĩa:

- `đặt món`
- `gọi món`
- `đặt đồ ăn`
- `order food`
- `food order`

Không nên dùng keyword quá rộng như `menu`, `món`, `ăn` vì dễ chặn luồng hỏi menu nhà hàng hoặc RAG.

Khi bot match mini-app, backend trả CTA dạng:

```txt
miniapp://food_order
```

Tablet sẽ tự mở mini-app tương ứng theo catalog. Nếu catalog không có URL, `food_order` vẫn fallback về env local cũ để không làm hỏng dev flow hiện tại.

Khi có CTA mini-app đang chờ, khách có thể:

- Bấm nút CTA trên tablet để mở app.
- Chat hoặc nói các câu xác nhận ngắn như `mở`, `open`, `yes`, `ok`, `đồng ý`, `bắt đầu`.

Tablet sẽ xử lý xác nhận này ở frontend và mở mini-app ngay, không gửi câu `mở` qua LLM để tránh bot trả lời lạc ngữ cảnh.

## Routing priority

`routingPriority` giúp xử lý trường hợp một câu hỏi match nhiều nguồn. Quy ước khuyến nghị:

- `1`: mini-app cần mở app thao tác trực tiếp.
- `2`: service form động.
- `3`: scenario/kịch bản.
- `4`: live API nếu muốn đưa sau kịch bản.
- `9`: RAG/LLM fallback.

Thực tế backend hiện dùng `routingPriority` của mini-app để so với service trigger. Scenario/live API/RAG vẫn có các rule riêng và được Routing Test Center cảnh báo conflict để admin chỉnh keyword/priorities trước khi vận hành.

Ngoài priority riêng của từng mini-app, mỗi khách sạn còn có `settings.routingPriorities` để cấu hình thứ tự nguồn tổng thể như mini-app, service, scenario, live API và RAG.

## Quan hệ với food-order hiện tại

Mini App Catalog chưa thay đổi logic đặt món cũ. Nó là lớp khai báo để các màn khác hiểu:

- App này mở ở đâu.
- Thuộc department nào.
- Status/SLA đọc từ đâu.
- Inbox hoặc notification nên highlight thế nào.

Food-order vẫn chạy bằng app `hospitality-food-order` và backend restaurant APIs, nhưng đã nhận runtime context/token theo Mini App Protocol như các mini-app hiện tại.

## Mini App Protocol tóm tắt

Chi tiết đầy đủ xem `docs/mini-app-protocol.md`.

Chuẩn kết nối mini-app được thiết kế để các app sau này như Spa Booking, Tour Booking hoặc Lost & Found có thể cắm vào bằng iframe/micro-frontend:

1. Tablet/Admin host đọc `MiniAppCatalog`.
2. Host kiểm tra `enabled`, `launchMode`, `allowedOrigins` và quyền trong `requiredScopes`.
3. Host truyền context tối thiểu cho app: `hotelId`, `apiKeyId`, `apiKeyLabel`, `sessionId`, `preferredLang`, `roomNumber`, `tableCode`.
4. Host gọi backend cấp `miniAppSessionToken` ngắn hạn cho app.
5. App gửi event về host theo `eventSchema` để host refresh activity feed, đóng modal hoặc mở payment flow.
6. Backend map activity của app về Guest Inbox/Staff Inbox qua `inboxMapping`.

Giai đoạn hiện tại ưu tiên `iframe` vì dễ deploy app độc lập. Khi một app cần tích hợp sâu hơn vào cùng bundle, có thể đổi `launchMode` sang `micro_frontend`.

## Mini app session token

Tóm tắt: tablet có endpoint:

```http
POST /v1/hotel/mini-apps/:appKey/session-token
X-API-Key: <tablet-api-key>
```

Payload:

```json
{
  "sessionId": "session-...",
  "preferredLang": "vi",
  "context": {
    "roomNumber": "402",
    "tableCode": "A01"
  }
}
```

Response trả về JWT ngắn hạn:

```json
{
  "token": "...",
  "tokenType": "Bearer",
  "expiresInSec": 900,
  "appKey": "food_order",
  "hotelId": "la-passion-premium-cau-go-hotel",
  "sessionId": "session-...",
  "preferredLang": "vi",
  "context": {}
}
```

Token payload có `typ = mini_app_session`, `appKey`, `hotelId`, `apiKeyId`, `sessionId`, `preferredLang`, `scopes`, `context`.

Hiện tại token được truyền thêm vào query `miniAppToken` song song với query cũ `apiKey`. Backend guest API chấp nhận `Authorization: Bearer <miniAppToken>` như fallback an toàn nếu app con không nhận được `X-API-Key`. Các app hiện tại `food_order`, `laundry`, `transport`, `maintenance` đều ưu tiên mini-app token nếu có và fallback API key khi cần.

## postMessage contract

Tóm tắt: mini app trong iframe có thể gửi message về tablet:

```json
{
  "type": "miniapp.event",
  "appKey": "food_order",
  "event": "food_order.submitted",
  "sessionId": "session-...",
  "payload": {
    "orderId": "...",
    "status": "submitted"
  },
  "action": {
    "refreshActivities": true,
    "closeModal": false
  }
}
```

Tablet chỉ xử lý message khi:

- `origin` nằm trong `allowedOrigins` của mini app hoặc URL fallback đang cấu hình.
- `type` là `miniapp.event` hoặc `hospitality.miniapp.event`.
- `appKey` khớp mini app đang được catalog cho phép.
- Nếu message có `sessionId` thì phải khớp session hiện tại.

Các event có chữ `submitted`, `cancelled`, `completed`, `payment`, `status`, `updated` sẽ tự refresh “Yêu cầu của bạn”. Nếu `action.closeModal = true` hoặc event là `miniapp.close`, tablet đóng modal iframe.

## Quy ước mở rộng mini-app mới

Khi thêm app mới:

1. Tạo catalog gốc trong `/catalogs` theo Spec chuẩn hóa catalog v2.
2. Chọn `statusDomain` riêng nếu app có workflow.
3. Gán department xử lý và assignment mode.
4. Khai báo `triggerKeywords` nếu muốn bot gợi ý mở app từ chat.
5. Chọn `routingPriority` để tránh đụng service/scenario/RAG.
6. Khai báo SLA/notification nếu app có trạng thái cần theo dõi.
7. Khai báo `launchMode`, `allowedOrigins`, `requiredScopes`, `contextSchema`, `eventSchema`.
8. Nếu app cần hiện trong tablet, tạo adapter map dữ liệu về Guest Activity Feed.
9. Nếu app cần hiện trong admin/staff/report, map dữ liệu theo `inboxMapping` và activity contract.
