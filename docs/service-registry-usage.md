# Service Registry Usage

## Dùng để làm gì?

`Service Registry` là lớp dịch vụ theo từng khách sạn. Nó cho phép khách sạn tạo các dịch vụ như dọn phòng, báo lỗi, đưa đón sân bay, spa/massage, giặt là, đặt tour... mà không cần thêm cột/bảng mới cho mỗi dịch vụ.

Khách có thể mở form dịch vụ bằng:

- nút `Dịch vụ nhanh` trên tablet
- bot trigger đúng nhu cầu trong chat/voice
- scenario action mở form dịch vụ
- CTA/deep link từ câu trả lời

## Luồng tạo dịch vụ chuẩn

Khuyến nghị hiện tại:

1. Vào `/catalogs`.
2. Tạo hoặc kiểm tra `Dịch vụ gốc`.
3. Vào `/hotels/[slug]`.
4. Tab dịch vụ chọn `Chọn dịch vụ chuẩn...`.
5. Áp dịch vụ gốc vào khách sạn.
6. Nếu cần, chỉnh riêng triggers, CTA, form schema, SLA/metadata cho khách sạn đó.

Không nên tạo service thủ công trùng nghĩa nếu đã có catalog gốc.

## Các cấu hình chính

### Triggers

Danh sách từ/cụm từ để bot nhận ra dịch vụ.

Ví dụ:

```json
["dọn phòng", "housekeeping", "clean room"]
```

Triggers có thể là nhiều từ/cụm từ, không chỉ một keyword.

### CTA

Cấu hình nút hành động cho khách.

Ví dụ:

```json
{
  "type": "form",
  "label": { "vi": "Mở form dọn phòng", "en": "Open housekeeping form" },
  "icon": "🧹"
}
```

### Form schema

Form động khách sẽ điền trên tablet.

Ví dụ:

```json
[
  {
    "key": "guestName",
    "role": "guest_name",
    "type": "text",
    "label": { "vi": "Tên khách", "en": "Guest name" },
    "required": true,
    "order": 1
  },
  {
    "key": "timeService",
    "role": "time_service",
    "type": "datetime",
    "label": { "vi": "Thời gian cần phục vụ", "en": "Service time" },
    "required": true,
    "order": 2
  },
  {
    "key": "guestNote",
    "role": "guest_note",
    "type": "textarea",
    "label": { "vi": "Ghi chú", "en": "Note" },
    "required": false,
    "order": 3
  }
]
```

Các field role quan trọng:

- `guest_name`: tên khách.
- `guest_phone`: số điện thoại khách.
- `room_number`: số phòng.
- `service_date`: ngày khách muốn được phục vụ.
- `service_time`: giờ khách muốn được phục vụ (`HH:mm` hoặc ISO datetime). Cùng với `service_date`, dùng cho SLA và cảnh báo.
- `quantity`: số lượng.
- `guest_note`: ghi chú của khách.

Lưu ý: không có role `time_service`. Form cũ dùng role này sẽ không được tính SLA theo giờ phục vụ. Nếu không có role, backend thử các key dự phòng `serviceDate`/`date`/`pickupDate`… và `serviceTime`/`time`/`pickupTime`…

### Metadata/SLA

Cấu hình vận hành mở rộng.

Ví dụ:

Các key code đang đọc (kiểm tra ngày 2026-12-18):

```json
{
  "sla": {
    "enabled": true,
    "assignDueMin": 5,
    "responseDueMin": 10,
    "warningBeforeServiceMin": 30,
    "allowGuestCancelBeforeAck": true
  },
  "activeListGraceMin": 0
}
```

- `assignDueMin`: quá số phút này chưa gán người hoặc bộ phận thì escalation `unassigned`. Không có thì dùng `responseDueMin`.
- `responseDueMin`: quá số phút này còn `submitted` thì escalation `unacknowledged`.
- `warningBeforeServiceMin`: số phút trước giờ phục vụ để báo "sắp tới hạn" (mặc định 30).
- `allowGuestCancelBeforeAck: false`: không cho khách hủy. Khách chỉ hủy được khi yêu cầu còn `submitted`.
- `activeListGraceMin`: sau giờ phục vụ bao nhiêu phút thì ẩn khỏi danh sách "đang thực hiện" của khách.

Các key `warningMinutesBefore`, `overdueGraceMinutes`, `allowGuestCancelBeforeStatus` trong bản doc cũ **không được code đọc**.

## Khi khách submit form

Backend sẽ:

- lưu `ServiceSubmission`
- lưu payload JSON khách nhập
- lưu `sourceApiKeyId`, `sourceApiKeyLabel`, `sourceApiKeyType`
- gắn `sessionId`, `conversationId`, `lifecycleId` nếu có
- ghi event `submitted`
- chép ghi chú của khách (role `guest_note`) vào `internalNote` dạng "Khách đặt: …". Hiện chỉ chạy khi field dùng key dự phòng, xem plan C7. Giờ phục vụ **không** được lưu thành cột riêng; SLA đọc lại từ payload.
- gửi Telegram notification nếu khách sạn đã cấu hình
- lưu thêm message vào conversations để admin thấy bot đã mở form và khách đã gửi form

## Trang admin liên quan

- `/hotels/[slug]`: cấu hình dịch vụ của từng khách sạn.
- `/catalogs`: quản lý dịch vụ gốc và trạng thái gốc.
- `/service-submissions`: xem danh sách form khách gửi, filter theo khách sạn/dịch vụ/trạng thái.
- `/service-audit`: xem timeline trạng thái theo từng submission.

## Tablet

Tablet hiển thị:

- quick services ở màn hình đầu.
- form động khi khách chọn dịch vụ.
- `Yêu cầu của bạn`/activity feed để khách xem yêu cầu đang thực hiện và yêu cầu đã kết thúc gần đây.

## Hạn chế đã biết (review 2026-12-18)

Xem [hotel-service-registry-review-plan.md](hotel-service-registry-review-plan.md):
- Tablet tự khớp trigger theo chuỗi con. Trigger mặc định `hỏng` khớp mọi câu có "không". Nên tạm bỏ trigger này cho tới khi sửa bộ so khớp.
- "Yêu cầu của bạn" lấy theo API key, nên khách sau trên cùng tablet thấy yêu cầu của khách trước.
- Giờ phục vụ tính theo UTC của server.
- `priority` của service: admin liệt kê số lớn lên trước, còn routing chọn số nhỏ trước.
- Lưu cài đặt khách sạn qua admin bị mất các key không có trong DTO, ví dụ `routingPriorities`.
- khách có thể hủy yêu cầu khi status còn cho phép, kèm lý do.

## Nguyên tắc tránh match nhầm

- Không mở form chỉ vì thấy một từ khóa quá chung như “giá”, “dịch vụ”.
- Nếu không chắc khách muốn đăng ký dịch vụ, hệ thống nên fallback qua scenario, live API, RAG, LLM trước.
- Service form chỉ nên mở khi match service rõ ràng hoặc khách bấm CTA.
