# API Key Actors & Scopes

## Mục tiêu

Giai đoạn hiện tại chưa bắt buộc staff/user đăng nhập. Hệ thống dùng API key như một actor thiết bị/kênh để biết yêu cầu phát sinh từ đâu.

Sau này khi có user/staff login, user sẽ là actor con người; API key vẫn giữ vai trò xác định thiết bị/kênh tích hợp.

## API key types

- `tablet`: tablet cho khách sử dụng.
- `staff_device`: thiết bị/quầy nội bộ của nhân viên.
- `integration`: hệ thống ngoài như CRM/PMS/automation.
- `readonly`: dashboard/monitor chỉ đọc.

## Default scopes

| Type | Default scopes |
| --- | --- |
| `tablet` | `chat:write`, `service:submit` |
| `staff_device` | `service:read`, `service:status:update`, `miniapp:food_order:read`, `miniapp:food_order:status:update` |
| `integration` | `service:read`, `service:submit`, `service:status:update`, `miniapp:food_order:read`, `miniapp:food_order:status:update`, `miniapp:food_order:payment:update` |
| `readonly` | `service:read` |

Admin `/hotels/[slug]` cho phép xem/sửa API key và chọn scope từ danh sách, không nhập tay tự do.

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

`hospitality-tablet` vẫn dùng như trước, chỉ cần API key có:

- `chat:write`
- `service:submit`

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

## Khi có user sau này

Không cần phá flow cũ. Chỉ bổ sung actor người thao tác:

```json
{
  "source": "user",
  "userId": "...",
  "userName": "Reception A"
}
```

API key tiếp tục định danh thiết bị/kênh, user định danh người thao tác.
