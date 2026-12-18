# API Key Actors & Scopes

## Mục tiêu

API key là actor **thiết bị/kênh**: tablet của khách, thiết bị dùng chung ở quầy, hệ thống tích hợp. Nó cho biết yêu cầu phát sinh từ đâu.

Người dùng nội bộ (admin, staff) đăng nhập bằng user/JWT, xem `identity-rbac-abac.md`. Khi thao tác bằng JWT, audit ghi user. Khi thao tác bằng API key, audit chỉ biết thiết bị/kênh.

## API key types

- `tablet`: tablet cho khách sử dụng.
- `staff_device`: thiết bị/quầy nội bộ của nhân viên.
- `integration`: hệ thống ngoài như CRM/PMS/automation.
- `readonly`: dashboard/monitor chỉ đọc.

## Default scopes

Scope mặc định theo code (`HotelService._defaultScopesForApiKeyType`), kiểm tra ngày 2026-12-18. Cột mini-app áp dụng cho từng app trong `food_order`, `laundry`, `transport`, `maintenance`, `lost_found`.

| Type | Scope chung | Scope mini-app |
| --- | --- | --- |
| `tablet` | `chat:write`, `service:submit` | `miniapp:<app>:create`, `miniapp:<app>:read` |
| `staff_device` | `service:read`, `service:status:update` | `miniapp:<app>:read`, `miniapp:<app>:status:update`; thêm `miniapp:laundry:payment:update`, `miniapp:transport:payment:update` |
| `integration` | `service:read`, `service:submit`, `service:status:update` | `miniapp:<app>:read`, `miniapp:<app>:status:update`; thêm `payment:update` cho `food_order`, `laundry`, `transport` |
| `readonly` | `service:read` | — |

Không loại key nào có `service:assign` theo mặc định. Muốn thiết bị gán việc thì phải tick thêm scope này.

Admin `/hotels/[slug]` cho phép xem/sửa API key và chọn scope từ danh sách. Lưu ý:
- Backend vẫn nhận mọi chuỗi scope, chưa validate theo danh mục.
- Đổi `type` mà không gửi `scopes` thì scope bị reset về mặc định của type mới.

## Department

API key có `department` để Staff Inbox lọc việc. Department lấy từ DB:

- danh mục gốc: `department_catalogs`.
- danh sách áp vào khách sạn: `hotel_departments`.

Admin cấu hình ở:

```txt
/catalogs -> Bộ phận gốc
/hotels/[slug] -> API Keys
```

`all` là department đặc biệt để xem toàn bộ việc.

## Tablet hiện cần gì?

`hospitality-tablet` cần API key có:

- `chat:write`
- `service:submit`
- `miniapp:<app>:create` và `miniapp:<app>:read` cho các mini-app được bật.

Tablet không cần quyền đổi trạng thái dịch vụ. Việc đổi trạng thái hiện làm trong admin, Staff Inbox hoặc thiết bị staff/integration sau này.

## Tracking source

Khi khách submit dịch vụ hoặc tạo order từ app con, backend nên lưu:

- `sourceApiKeyId`
- `sourceApiKeyLabel`
- `sourceApiKeyType`
- `sessionId`
- `tableCode` nếu có

Ví dụ:

```json
{
  "sourceApiKeyLabel": "caugo_sanh",
  "sourceApiKeyType": "tablet",
  "sessionId": "session-1783494835359-immqc"
}
```

Nhờ vậy admin biết yêu cầu phát sinh từ tablet/kênh nào mà chưa cần user system.

## Update service status by API key

API key có scope `service:status:update` có thể đổi trạng thái submission qua runtime API:

```http
PATCH /v1/hotel/service-submissions/:id/status
X-API-Key: <staff_or_integration_api_key>
Content-Type: application/json

{
  "status": "processing",
  "note": "Lễ tân đã nhận xử lý"
}
```

Backend ghi actor dạng API key:

```json
{
  "source": "api_key",
  "apiKeyId": "...",
  "apiKeyLabel": "Quầy lễ tân",
  "apiKeyType": "staff_device"
}
```

Admin JWT vẫn có thể đổi trạng thái, event ghi:

```json
{
  "source": "admin"
}
```

Ngoài endpoint trên, thiết bị staff dùng API key còn có `GET /v1/staff/inbox` và các route `PATCH /v1/staff/...` (đổi trạng thái service, food-order, laundry, maintenance) để kiểm tra bằng scope.

## Hạn chế đã biết (review 2026-12-18)

- API key được **lưu plaintext** trong DB, và màn danh sách trả lại nguyên key.
- `PUT/DELETE /v1/admin/api-keys/:id` chưa kiểm tra key thuộc khách sạn của người gọi (IDOR).
- Key của khách sạn đã deactivate vẫn dùng được. Key không có hạn dùng.
- Thiết bị dùng chung ở quầy có quyền đổi trạng thái thanh toán mà audit không biết người thao tác.
- WebSocket: API key subscribe được toàn bộ hội thoại của khách sạn (xem `human-in-the-loop-websocket.md`).
- Kế hoạch sửa: [rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md) (C3, C4, D1–D3, B1).

## Actor người thao tác

Khi người thao tác đăng nhập bằng user/JWT, audit ghi thêm actor người:

```json
{
  "source": "user",
  "userId": "...",
  "userName": "Reception A"
}
```

API key tiếp tục định danh thiết bị/kênh, user định danh người thao tác.
