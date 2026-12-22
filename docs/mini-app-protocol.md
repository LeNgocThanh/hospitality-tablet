# Mini App Protocol

Tài liệu này chuẩn hóa cách các mini-app như `food_order`, `laundry`, `transport`, `maintenance`, `lost_found` và các app tương lai cắm vào tablet/admin/staff mà không phải nối riêng từng app.

## Mục tiêu

- Mỗi mini-app có cùng cách khai báo, mở app, nhận context, xác thực, gửi event và map về activity.
- Thêm app mới ít phải sửa tablet/staff/admin.
- Tránh hardcode app theo từng màn hình khi số lượng mini-app tăng.
- Bảo đảm audit, permission, status workflow và SLA vẫn đọc được từ catalog/DB.

## Các thành phần tham gia

- `MiniAppCatalog`: catalog gốc khai báo app.
- Host app: tablet, admin hoặc staff app mở mini-app.
- Mini-app frontend: app chạy iframe, micro-frontend hoặc external URL.
- Backend module riêng của mini-app: ví dụ restaurant, laundry, transport, maintenance.
- Activity adapter: map dữ liệu riêng của mini-app về activity chung cho tablet/staff/admin.

## App key và namespace

Quy ước:

- `appKey` dùng snake_case, duy nhất toàn hệ thống.
- Permission dùng namespace `miniapp:{appKey}:action`.
- Status domain nên riêng cho từng nghiệp vụ nếu workflow khác nhau.

Ví dụ:

```txt
food_order          → miniapp:food_order:read
laundry             → miniapp:laundry:create
transport           → miniapp:transport:status:update
maintenance         → miniapp:maintenance:manage
lost_found          → miniapp:lost_found:read
spa_booking         → miniapp:spa_booking:create
```

## Mini App Catalog contract

Mỗi mini-app nên có tối thiểu:

```txt
appKey
name
description
icon
url hoặc route
launchMode
allowedOrigins
enabled
priority
triggerKeywords
routingPriority
groupKey
departmentKey / departmentKeys
statusDomain
statusWorkflowKey
requiredScopes
contextSchema
eventSchema
inboxMapping
sla
notificationRules
metadata
```

Quy ước:

- `url`: dùng khi app chạy độc lập như `hospitality-food-order`.
- `route`: dùng khi app nằm trong cùng frontend host.
- `launchMode`: `iframe`, `micro_frontend`, `external`.
- `allowedOrigins`: bắt buộc nếu `launchMode = iframe`.
- `routingPriority`: số nhỏ hơn được ưu tiên khi trigger trùng.
- `requiredScopes.guest`: scope cần cho API key hoặc mini-app token ở phía khách.
- `requiredScopes.staff/admin`: scope cần nếu mở app từ staff/admin.

## Launch context

Host truyền context chuẩn cho mini-app qua query string và/hoặc mini-app session token.

Query khuyến nghị:

```txt
apiUrl
apiKey
hotelId
sessionId
lang
roomNumber
tableCode
sourceTabletLabel
miniAppToken
miniAppTokenType
miniAppTokenExpiresIn
```

Không phải app nào cũng dùng hết. App nên bỏ qua field không liên quan.

Ví dụ URL:

```txt
http://localhost:5178?apiUrl=http%3A%2F%2Flocalhost%3A3000&hotelId=la-passion-premium-cau-go-hotel&sessionId=session-123&lang=vi&roomNumber=402&miniAppToken=...
```

## Mini-app session token

Host nên gọi endpoint cấp token ngắn hạn:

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

Response:

```json
{
  "token": "...",
  "tokenType": "Bearer",
  "expiresInSec": 900,
  "appKey": "transport",
  "hotelId": "la-passion-premium-cau-go-hotel",
  "sessionId": "session-...",
  "preferredLang": "vi",
  "context": {}
}
```

Backend guest API nên chấp nhận:

```http
Authorization: Bearer <miniAppToken>
```

và fallback:

```http
X-API-Key: <tablet-api-key>
```

Từ 2026-12-18 (nhánh `fix/restaurant-vietqr-batch1`), **tablet không còn truyền `apiKey` lên URL mini-app**, chỉ truyền `miniAppToken`. `X-API-Key` chỉ còn dùng khi mini-app được mở ngoài tablet (online, QR bàn cũ). Từ 2026-12-22, QR bàn mới đổi chữ ký QR lấy mini-app token `apiKeyType = table_qr` qua `POST /v1/restaurant/table-sessions` (xem [food-order-module.md](food-order-module.md)). Không xin được token thì tablet báo lỗi và không mở app.

Quy tắc của mini-app token:
- Sống 15 phút. Làm mới bằng cách gọi lại `POST /v1/hotel/mini-apps/:appKey/session-token` với header `Authorization: Bearer <token đang có>`; chỉ làm mới được cho đúng `appKey` của token.
- `context` (phòng/bàn) lấy từ API key của tablet; body `context` bị bỏ qua.
- `scopes` chỉ gồm scope `miniapp:<appKey>:*` và scope guest bắt buộc của app, không mang toàn bộ scope của key.
- Hiện chỉ food-order tự làm mới token (mỗi 10 phút và khi gặp 401). Laundry, transport, maintenance, lost-found chưa làm mới, nên mở quá 15 phút sẽ lỗi 401 (cần bổ sung khi review từng app).

## postMessage contract

Mini-app gửi event về host theo schema:

```json
{
  "type": "miniapp.event",
  "appKey": "transport",
  "event": "transport_request.submitted",
  "sessionId": "session-...",
  "payload": {
    "requestId": "...",
    "requestCode": "TR-...",
    "status": "submitted"
  },
  "action": {
    "refreshActivities": true,
    "closeModal": false,
    "openUrl": "",
    "focusActivityId": ""
  }
}
```

Host chỉ xử lý khi:

- `origin` nằm trong `allowedOrigins` hoặc URL fallback hợp lệ.
- `type` là `miniapp.event` hoặc `hospitality.miniapp.event`.
- `appKey` khớp app đang được mở.
- Nếu có `sessionId`, giá trị phải khớp session hiện tại.

## Event naming

Quy ước event:

```txt
{entity}.submitted
{entity}.updated
{entity}.cancelled
{entity}.completed
{entity}.status.updated
{entity}.payment.created
{entity}.payment.updated
{entity}.payment.paid
miniapp.close
miniapp.ready
miniapp.error
```

Ví dụ:

```txt
food_order.submitted
laundry_order.cancelled
transport_request.submitted
maintenance_ticket.cancelled
lost_found_case.cancelled
```

Các event có `submitted`, `cancelled`, `completed`, `payment`, `status`, `updated` nên mặc định refresh activity feed.

## Activity Feed contract

Backend adapter của mỗi mini-app nên map về dạng chung:

```json
{
  "id": "transport:uuid",
  "sourceId": "uuid",
  "type": "transport_request",
  "appKey": "transport",
  "title": "Đặt xe TR-...",
  "summary": "Đón sân bay · Phòng 402 · 2 khách",
  "status": "submitted",
  "statusGroup": "active",
  "paymentStatus": "unpaid",
  "sourceApiKeyId": "...",
  "sourceApiKeyLabel": "Tablet sảnh",
  "sessionId": "session-...",
  "department": "frontdesk",
  "departments": ["frontdesk", "bell"],
  "createdAt": "2026-08-07T08:00:00.000Z",
  "updatedAt": "2026-08-07T08:05:00.000Z",
  "canCancel": true,
  "raw": {}
}
```

Các màn dùng contract này:

- Tablet `Yêu cầu của bạn`.
- Admin `/guest-inbox`.
- Staff app inbox.
- Supervisor workload.
- Operations reports.

## Status workflow

Mỗi mini-app có workflow riêng trong `status_catalogs` nếu trạng thái có thứ tự nghiệp vụ.

Quy ước:

- `domain`: ví dụ `transport_request`.
- `value`: mã trạng thái.
- `label`: nhãn đa ngôn ngữ.
- `group`: `active`, `ended`, `error`.
- `terminal`: trạng thái cuối.
- `priority`: thứ tự hiển thị.
- `metadata.allowedTo`: danh sách trạng thái tiếp theo hợp lệ.

Ví dụ:

```json
{
  "domain": "transport_request",
  "value": "quoted",
  "label": { "vi": "Đã báo giá", "en": "Quoted" },
  "group": "active",
  "terminal": false,
  "priority": 40,
  "metadata": {
    "allowedTo": ["guest_confirmed", "quote_rejected", "quote_pending", "cancelled"]
  }
}
```

FE chỉ nên hiển thị các trạng thái lấy từ catalog/allowedTo, không hardcode thứ tự trạng thái trong app nếu backend đã có catalog.

## Permission contract

Nhóm action khuyến nghị:

```txt
miniapp:{appKey}:read
miniapp:{appKey}:create
miniapp:{appKey}:update
miniapp:{appKey}:cancel
miniapp:{appKey}:status:update
miniapp:{appKey}:payment:update
miniapp:{appKey}:manage
```

Guest/tablet thường chỉ cần:

```txt
miniapp:{appKey}:create
miniapp:{appKey}:read
miniapp:{appKey}:cancel
```

Staff thường cần:

```txt
miniapp:{appKey}:read
miniapp:{appKey}:status:update
```

Admin/manager cần:

```txt
miniapp:{appKey}:manage
miniapp:{appKey}:payment:update
```

## Error contract

Mini-app nên hiển thị lỗi thân thiện và gửi event lỗi nếu lỗi ảnh hưởng host:

```json
{
  "type": "miniapp.event",
  "appKey": "transport",
  "event": "miniapp.error",
  "sessionId": "session-...",
  "payload": {
    "code": "TRANSPORT_REQUEST_CREATE_FAILED",
    "message": "Không gửi được yêu cầu đặt xe."
  },
  "action": {
    "refreshActivities": false,
    "closeModal": false
  }
}
```

Không gửi stack trace hoặc token về `postMessage`.

## Security rules

- Host phải validate `origin`.
- Mini-app không tự tin query `hotelId` nếu backend đã xác thực từ API key/token.
- Token mini-app phải ngắn hạn.
- Không log `apiKey` hoặc `miniAppToken` ra UI.
- Không hiển thị full launch URL trong modal tablet.
- `allowedOrigins` nên khai báo rõ domain production, không dùng wildcard.

## UX rules cho iframe tablet

- Layout mobile/tablet first.
- Không dùng modal quá rộng bên trong iframe nếu host đã là modal.
- Các nút submit/cancel phải rõ ràng, dễ bấm.
- Sau submit/cancel nên lưu local history nếu app có lịch sử riêng.
- Sau event thành công nên `postMessage` để host refresh activity.
- Nếu có order/request đang mở, hiển thị trạng thái ngắn gọn cho khách.

## Checklist thêm mini-app mới

1. Tạo backend module/entity/API riêng nếu nghiệp vụ đủ lớn.
2. Tạo `statusDomain` trong `status_catalogs` nếu có workflow.
3. Tạo permission catalog `miniapp:{appKey}:*`.
4. Tạo Mini App Catalog với URL, trigger, department, scopes và allowed origins.
5. Tạo frontend mini-app đọc launch context chuẩn.
6. Dùng `miniAppToken` hoặc fallback `X-API-Key`.
7. Gửi `postMessage` theo contract.
8. Map dữ liệu về Activity Feed contract.
9. Nối Staff Inbox nếu nhân viên cần xử lý.
10. Nối Admin page/report nếu cần quản trị riêng.
11. Thêm docs riêng của mini-app và cập nhật `system-overview.md`.

## Hiện trạng 5 mini-app

| App | App key | Status domain | Activity feed | Staff inbox | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| Food order | `food_order` | `food_order` | Có | Có | Có bill/session/payment riêng. |
| Laundry | `laundry` | `laundry_order` | Có | Có | Có bill/payment/VietQR. |
| Transport | `transport` | `transport_request` | Có | Có | Có báo giá, nhà xe và workflow quote. |
| Maintenance | `maintenance` | `maintenance_ticket` | Có | Có | Có worklog, ảnh, chi phí, nghiệm thu. |
| Lost & Found | `lost_found` | `lost_found_case` | Có | Có | Case dài hạn, task ngắn hạn, ảnh/video và trả đồ. |

## Nguyên tắc tránh ngợp khi nhiều mini-app

- Tablet chỉ hiển thị app theo catalog được enable và quyền API key.
- Nhóm app theo `groupKey`.
- Search/trigger phải dùng keyword cụ thể.
- Activity feed dùng một contract chung, không tạo drawer riêng cho từng app.
- Staff app lọc theo department và permission, không hiển thị mọi app cho mọi nhân viên.
- Admin quản lý catalog gốc ở Platform App, hotel admin chỉ áp dụng/cấu hình theo khách sạn khi cần.
