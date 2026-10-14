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
- `room_number`: số phòng.
- `time_service`: thời gian khách muốn được phục vụ, dùng cho SLA/cảnh báo.
- `guest_note`: ghi chú của khách.

### Metadata/SLA

Cấu hình vận hành mở rộng.

Ví dụ:

```json
{
  "sla": {
    "enabled": true,
    "warningMinutesBefore": 15,
    "overdueGraceMinutes": 0,
    "allowGuestCancelBeforeStatus": ["submitted", "acknowledged"]
  }
}
```

## Khi khách submit form

Backend sẽ:

- lưu `ServiceSubmission`
- lưu payload JSON khách nhập
- lưu `sourceApiKeyId`, `sourceApiKeyLabel`, `sourceApiKeyType`
- gắn `sessionId`, `conversationId`, `lifecycleId` nếu có
- ghi event `submitted`
- lưu `guestNote`/`timeService` dạng field chuẩn nếu form có role tương ứng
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
- khách có thể hủy yêu cầu khi status còn cho phép, kèm lý do.

## Nguyên tắc tránh match nhầm

- Không mở form chỉ vì thấy một từ khóa quá chung như “giá”, “dịch vụ”.
- Nếu không chắc khách muốn đăng ký dịch vụ, hệ thống nên fallback qua scenario, live API, RAG, LLM trước.
- Service form chỉ nên mở khi match service rõ ràng hoặc khách bấm CTA.
