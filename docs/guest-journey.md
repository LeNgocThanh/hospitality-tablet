# Guest Journey

## Mục tiêu

`/guest-journeys` là trang nhìn theo hành trình phục vụ của khách, không thay thế `/conversations`.

- `/conversations`: xem log hội thoại và hỗ trợ cải thiện RAG.
- `/guest-journeys`: gom các hoạt động theo `sessionId/lifecycle` để thấy khách đã chat gì, gọi dịch vụ nào, survey ra sao.

## Dữ liệu đang gom

Mỗi journey dùng `ConversationLifecycle` làm trục chính.

Khi mở một journey, admin thấy timeline gồm:

- `Conversation`: câu khách hỏi và bot trả lời.
- `ServiceSubmission`: form dịch vụ đã mở/gửi trong cùng `sessionId`.
- `Survey`: điểm hài lòng và comment nếu có.

## Nguyên tắc

- Không ghi thêm conversation giả khi admin xem journey.
- Không thay đổi trạng thái dịch vụ trong trang này; việc vận hành vẫn nằm ở `/service-submissions`, `/staff-inbox` hoặc staff app sau này.
- Timeline sắp xếp theo thời gian tăng dần để đọc đúng mạch khách đã trải qua.
- Service submission được filter theo `sessionId` từ backend để tránh tải toàn bộ dữ liệu về browser.

## Hướng mở rộng

- Thêm food-order/mini-app events vào timeline khi cần.
- Thêm bộ lọc survey thấp, có service quá hạn, có lỗi bot.
- Thêm nút tạo RAG draft từ một đoạn journey kém.
- Thêm trạng thái “vấn đề đã được xử lý” ở tầng vận hành sau khi có user/staff app.
