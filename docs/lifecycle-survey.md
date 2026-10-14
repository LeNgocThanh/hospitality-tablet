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
