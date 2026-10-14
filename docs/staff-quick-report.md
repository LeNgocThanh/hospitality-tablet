# Staff Quick Report bằng text/voice

Tính năng này giúp nhân viên cập nhật việc nhanh bằng cách nhập text hoặc nói trực tiếp trong Staff App.

## Mục tiêu

- Giảm thao tác khi nhân viên đang làm việc thực địa.
- Cho phép báo cáo nhanh kiểu “đã dọn xong”, “đang dọn”, “thiếu khăn”, “giặt xong”, “đã giao khách”.
- Tự cập nhật trạng thái nếu nội dung đủ chắc chắn.
- Luôn lưu note, actor và thời điểm vào timeline/audit.

## Phạm vi hiện tại

Đã áp dụng cho:

- `service_submission`: ví dụ dọn phòng/housekeeping.
- `laundry_order`: đơn giặt là từ mini app laundry.

Food-order, transport và maintenance có workflow riêng nên sẽ mở rộng bằng adapter riêng khi cần.

## API

```http
POST /v1/staff/me/service-submissions/:id/quick-report
POST /v1/staff/me/laundry-orders/:id/quick-report
```

Quyền:

```txt
service:status:update
miniapp:laundry:status:update
```

Body:

```json
{
  "hotelSlug": "la-passion-premium-cau-go-hotel",
  "text": "Đã giặt xong, chờ giao khách",
  "autoApply": true
}
```

Response khi tự cập nhật:

```json
{
  "success": true,
  "applied": true,
  "action": {
    "action": "update_status",
    "nextStatus": "ready",
    "note": "Đã giặt xong, chờ giao khách",
    "confidence": 0.95
  }
}
```

Response khi chưa đủ chắc chắn:

```json
{
  "success": true,
  "applied": false,
  "message": "Chưa đủ chắc chắn để tự cập nhật. Vui lòng kiểm tra lại trước khi áp dụng."
}
```

## Nguyên tắc xử lý

Backend không để LLM tự đổi trạng thái trực tiếp.

Luồng an toàn:

```txt
Text/voice transcript
→ Rule parser nhanh
→ LLM parser fallback nếu rule chưa chắc
→ Backend validate status/quyền/hotel scope
→ Backend gọi service update status tương ứng
→ Ghi timeline/audit
→ Gửi notification nếu module có rule notification tương ứng
```

## Mapping mặc định

Service submission:

- “đã dọn xong”, “xong”, “phòng sạch”, “done”, “completed” → `completed`
- “đang dọn”, “đang làm”, “bắt đầu xử lý” → `processing`
- “đã nhận”, “nhận việc” → `acknowledged`
- “thiếu khăn”, “không vào được phòng”, “khách trong phòng”, “cần thêm nước” → giữ trạng thái hiện tại và thêm note

Laundry order:

- “đã nhận đồ”, “nhận đồ”, “received” → `accepted`
- “đang giặt”, “đang là”, “đang ủi”, “đang xử lý” → `processing`
- “giặt xong”, “là xong”, “sẵn sàng giao”, “ready” → `ready`
- “đã giao”, “đã trả đồ”, “delivered” → `delivered`
- “hoàn tất”, “khách nhận đủ”, “completed” → `completed`
- “hủy”, “khách hủy”, “cancelled” → `cancelled`
- “thiếu”, “rách”, “ố”, “mất đồ” → giữ trạng thái hiện tại và thêm note

## Staff App

Trong `hospitality-staff`, mỗi service submission hoặc laundry order đang mở có panel:

- Ô nhập báo cáo nhanh.
- Nút `Nói` dùng Web Speech API của trình duyệt.
- Nút `Gửi` gọi quick-report endpoint tương ứng với loại việc.

Voice hiện xử lý ở frontend bằng browser speech recognition. Nếu trình duyệt/thiết bị không hỗ trợ, nhân viên vẫn nhập text bình thường.

## Audit

Khi áp dụng thành công:

- Service submission ghi `service_submission_events`.
- Laundry order ghi `laundry_status_logs`.
- Metadata/note lưu thêm dấu vết `quickReport`, `originalText`, `parsedAction` nếu module hỗ trợ.
- Actor lấy từ JWT user hiện tại.

## Hướng mở rộng

- Thêm preview/confirm UI khi confidence thấp.
- Hỗ trợ STT backend/offline thay vì chỉ Web Speech API.
- Mở rộng sang maintenance worklog: nói “đã thay bóng đèn, cần nghiệm thu”.
- Mở rộng sang food-order/transport theo adapter riêng.
- Cấu hình keyword/mapping theo từng service catalog, mini-app catalog hoặc playbook.
