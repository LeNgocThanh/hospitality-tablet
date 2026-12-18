# Lifecycle & Survey

## Lifecycle

Conversation được gom vào lifecycle/session để admin nhìn theo một chu trình phục vụ thay vì chỉ từng message rời rạc.

Close reasons:

- `manual`: khách xác nhận muốn dừng phiên.
- `idle`: không có tương tác sau một khoảng timeout.
- `app_closed`: app/browser đóng nhưng vẫn áp dụng logic timeout hoặc xác nhận phù hợp.
- `unknown`: fallback khi không xác định được lý do.

## Conversations

Admin `/conversations` hiển thị theo lifecycle:

- Câu hỏi đầu tiên thay cho session raw.
- Messages trong lifecycle.
- Survey nếu có.
- Dữ liệu service/form mở trong chat cũng nên được lưu vào conversation để không thiếu ngữ cảnh.

## Survey

Sau khi lifecycle close, tablet có thể hiển thị survey nhẹ nhàng.

Survey lưu:

- Score/label.
- Comment nếu có.
- Lifecycle/session liên quan.

Survey kém có thể dùng làm đầu vào cải thiện RAG/scenario/service về sau.

## Hạn chế đã biết (review 2026-12-18)

Chi tiết: [session-analytics-review-plan.md](session-analytics-review-plan.md).

Quyền riêng tư và bảo mật:
- `saveConversations=false` chưa được tôn trọng ở `summary` của session (`firstUserText`/`lastUserText`/`lastBotText`).
- Context của session đang chứa toàn bộ `hotel.settings`, gồm cả secret.
- Session memory không gắn với hotel/API key: `GET/DELETE /v1/session/:sessionId` dùng được với API key bất kỳ.

Survey:
- Survey được đánh dấu `sent` từ lượt trả lời đầu tiên, thay vì khi đóng lifecycle.
- Điểm survey chưa được validate.

Thống kê và thời hạn:
- `turns` bị đếm gấp đôi, vì mỗi lượt cập nhật session 2 lần.
- Memory hội thoại hết hạn sau 30 phút, trong khi lifecycle đóng sau `VOICE_BOT_IDLE_TIMEOUT_MS` (mặc định 10 phút).
- Bản in-memory không kiểm tra hết hạn khi đọc.
- Thống kê theo ngày (`byDay`) đang gom theo UTC, chưa theo múi giờ khách sạn.
- Chưa có chính sách thời gian lưu hội thoại (câu hỏi Q5 trong [review-summary-and-decisions.md](review-summary-and-decisions.md)).
