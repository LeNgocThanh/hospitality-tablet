# Service Notifications via Telegram

## Mục tiêu

Khi khách submit form dịch vụ trên tablet, backend lưu `ServiceSubmission` rồi gửi thông báo Telegram nếu khách sạn đã bật cấu hình.

Telegram là kênh thông báo nhanh ở **cấp khách sạn** (group lễ tân hoặc bộ phận). Hiện đã có staff app với notification trong app (xem `notification-rules-and-service-assignment.md`), nhưng Telegram vẫn là kênh ngoài app duy nhất đang chạy, và chỉ cho yêu cầu dịch vụ mới.

## Cấu hình trong admin

Vào:

```txt
Hotels -> chọn khách sạn -> Cài đặt -> Telegram thông báo dịch vụ
```

Điền:

- `Telegram Bot Token`: token lấy từ `@BotFather`.
- `Telegram Chat ID`: ID group/channel nhận thông báo, ví dụ `-1001234567890`.
- Bật toggle Telegram notification.

Nếu chưa tạo rule riêng, hệ thống sẽ gửi mọi `ServiceSubmission` mới vào Telegram mặc định.

## Notification workflow rules

Trong cùng phần cài đặt, mục `Notification workflow nâng cao` cho phép tạo nhiều rule:

- `Tên rule`: tên hiển thị trong tin Telegram để biết rule nào đã bắn.
- `Dịch vụ áp dụng`: chọn một hoặc nhiều dịch vụ; bỏ trống nghĩa là tất cả dịch vụ.
- `Bộ phận áp dụng`: lọc theo bộ phận gắn với service, ví dụ housekeeping/frontdesk/restaurant.
- `Sự kiện trigger`: hiện tại hỗ trợ `submitted` khi khách gửi yêu cầu mới.
- `Trạng thái áp dụng`: thường dùng `submitted`.
- `Bot token riêng cho rule`: tùy chọn, để trống sẽ dùng token mặc định.
- `Chat ID riêng cho rule`: tùy chọn, dùng để gửi từng bộ phận vào từng group Telegram khác nhau.

Ví dụ:

- Rule `Housekeeping nhận yêu cầu mới`: chọn bộ phận `housekeeping`, chat ID group buồng phòng.
- Rule `Frontdesk nhận tour/spa`: chọn dịch vụ `Tour booking`, `Spa / Massage`, chat ID group lễ tân.

## Fallback bằng `.env`

Nếu hotel chưa điền token/chat ID riêng, backend có thể dùng biến môi trường:

```env
TELEGRAM_ENABLED=true
TELEGRAM_BOT_TOKEN=123456:ABC...
TELEGRAM_CHAT_ID=-1001234567890
```

## Cách lấy chat ID nhanh

1. Tạo bot bằng `@BotFather`.
2. Thêm bot vào Telegram group của lễ tân/operation.
3. Gửi một tin bất kỳ vào group.
4. Gọi:

```txt
https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getUpdates
```

5. Tìm `chat.id` trong response.

## Nội dung thông báo

Thông báo gồm:

- tên khách sạn.
- tên rule nếu có.
- tên dịch vụ.
- trạng thái.
- session/API key nguồn.
- thời gian.
- payload key/value khách đã nhập.
- submission ID.

## Lưu ý vận hành

- Telegram lỗi chỉ log warning, không làm khách submit form thất bại.
- Telegram không thay thế audit DB; mọi thay đổi vẫn phải ghi `service_submission_events`.
- Rule hiện tại áp dụng cho yêu cầu mới `submitted`; các rule đổi trạng thái/SLA escalation nên bổ sung khi có staff workflow ổn định hơn.
- Google Sheets/Webhook adapter nếu làm sau nên dùng cùng event `ServiceSubmission`, không tạo pipeline riêng.

## Hạn chế đã biết (review 2026-12-18)

- **Bot token nằm trong `hotel.settings`**, kể cả token riêng của rule. Hậu quả:
  - token bị chép vào context của conversation session;
  - token trả ra qua staff API và qua API đọc settings.
  
  Khi sửa (tách secret khỏi settings), phải **đổi bot token** trên `@BotFather`. Xem [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md) A3 và [session-analytics-review-plan.md](session-analytics-review-plan.md) A1.
- Telegram chưa dùng cho handoff hội thoại, khẩn cấp hoặc quá SLA. Kênh Telegram cá nhân trong profile user cũng chưa được dùng để gửi (notifications plan C3).
