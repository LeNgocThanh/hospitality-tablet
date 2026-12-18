# Notifications và Staff / Human-in-the-loop – Kết quả review code và kế hoạch sửa

Trạng thái: **đã review, chưa code**.

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt (đánh số Q1–Q30): [review-summary-and-decisions.md](review-summary-and-decisions.md).

Phạm vi:
- `apps/gateway/src/notifications/*`: notification, rule, delivery, cron escalation, Telegram;
- realtime: `conversation-realtime.gateway.ts` (WebSocket) và `ConversationRealtimeService` (SSE, Redis backplane);
- các endpoint chat của staff trong `staff.controller.ts`: danh sách handoff, đọc tin, gửi tin, duyệt AI draft, đổi bot mode;
- luồng handoff trong orchestrator.

Các lỗi liên quan đã ghi ở plan khác và sẽ sửa cùng đợt:
- override bot mode bị xóa sau 1 tin của khách: [session-analytics B1](session-analytics-review-plan.md);
- context chứa secret: [session-analytics A1](session-analytics-review-plan.md);
- khẩn cấp không báo nhân viên: [scenario A2](scenario-review-plan.md).

## A. Bảo mật và quyền riêng tư

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | **API key của tablet nghe được toàn bộ hội thoại của khách sạn.** WebSocket `conversation.subscribe` với API key chỉ kiểm tra `hotelId`; không gửi `sessionId` thì nhận stream **cả khách sạn**, gửi `sessionId` bất kỳ thì nghe phiên của khách khác. API key nằm trên tablet nên dễ bị lấy ra. | `conversation-realtime.gateway.ts` `subscribe`/`canAccessHotel` | Rất cao |
| A2 | **AI draft chưa duyệt bị gửi tới tablet của khách.** `logConversationEvent(senderType='ai_draft')` emit lên kênh session, và tablet đang subscribe kênh đó. UI tablet chỉ hiển thị tin `staff` nên khách không thấy, nhưng dữ liệu vẫn tới thiết bị. Event còn kèm toàn bộ `meta` nội bộ (actor, tên nhân viên, lý do handoff…). | `ConversationRealtimeService.emitConversation` | Cao |
| A3 | Telegram `botToken` nằm trong `hotel.settings.serviceNotifications.telegram`, nên cũng bị chép vào context session và lộ qua staff API (cùng nguyên nhân session-analytics A1). Phải đổi token sau khi sửa. | `service-notification.service.ts` | Cao |
| A4 | Notification handoff chứa tin nhắn của khách (`userText`) ở body và payload, kể cả khi hotel tắt `saveConversations`. | `notifyConversationHandoff` | Trung bình |
| A5 | WebSocket kiểm tra JWT **một lần** khi subscribe; token hết hạn hoặc quyền bị thu hồi thì socket vẫn nhận dữ liệu cho tới khi ngắt kết nối. | gateway | Thấp |

## B. Human-in-the-loop – luồng vận hành

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| B1 | Ở `human_full` (hoặc khi staff đã nhận chat), **mỗi** tin của khách đều nhận lại câu "Mình đã chuyển tin nhắn của bạn cho nhân viên…" kèm audio. Khách đang chat với nhân viên mà bot cứ chen câu này vào. | orchestrator `_buildHumanHandoffResponse` | Cao |
| B2 | Không có **SLA cho handoff**: khách chờ nhân viên mà không ai nhận thì chờ mãi, không leo thang, không có câu dự phòng (gọi lễ tân hoặc bot quay lại hỗ trợ). | orchestrator, notifications | Cao |
| B3 | Không có **người phụ trách hội thoại**: nhiều nhân viên có thể cùng trả lời một khách, không có cơ chế "nhận chat", không biết ai đang xử lý. Hội thoại cũng không được tính vào workload/supervisor. | staff.controller | Cao |
| B4 | Duyệt AI draft không kiểm tra `draftStatus === 'pending'`: duyệt lại draft đã duyệt hoặc 2 nhân viên duyệt cùng lúc thì **khách nhận 2 tin**. Draft cũng không có hạn: khách đã rời đi lâu mà draft vẫn duyệt được. | `decideAiDraft` | Cao |
| B5 | Tin nhân viên gửi và draft đã duyệt **không được ghi vào memory hội thoại** (`SessionService`). Khi bot trả lời lại, LLM không biết nhân viên đã nói gì. | staff.controller, session | Cao |
| B6 | Chống gửi trùng notification handoff dùng `handoffNotification.notifiedAt` **cho cả phiên**: sau lần đầu, nếu bot trả lời lại rồi lại cần nhân viên thì không còn notification. Ngược lại, lỗi ghi đè context (session-analytics B1) làm cờ này mất liên tục và gây gửi lặp. | orchestrator `_notifyHandoffIfNeeded` | Trung bình |
| B7 | Tin hệ thống khi đổi mode ("Nhân viên đã chuyển chế độ hội thoại sang human_full.") được lưu như `botText` (tiếng Việt, tên mode kỹ thuật), lẫn với tin trả lời khách trong lịch sử, export và webhook. | `updateConversationBotMode` | Thấp |
| B8 | Nhân viên trả lời khách nói English mà mặc định `lang = 'vi'`; không có gợi ý dịch hoặc nháp theo ngôn ngữ của khách. | `sendConversationMessage` | Thấp (cải tiến) |

## C. Notifications

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| C1 | **Trạng thái đã đọc dùng chung cho cả bộ phận**: notification gửi cho bộ phận là 1 dòng, một nhân viên đọc hoặc "đọc tất cả" thì **mọi người trong bộ phận** thấy là đã đọc. Notification ưu tiên cao (handoff, khẩn cấp, quá SLA) có thể bị "đọc" bởi người không xử lý. | `markRead`, `markAllRead` | Cao |
| C2 | **Cron escalation chỉ lấy 100 việc cũ nhất** (`ORDER BY createdAt ASC LIMIT 100`) trong các trạng thái active, gồm cả `sent`/`failed` có thể tồn mãi. Khi có trên 100 việc cũ, việc mới **không bao giờ được xét SLA**. | `scanServiceSubmissionEscalations` | Cao |
| C3 | Chỉ có thông báo **trong app**. Kênh cá nhân (Telegram/Zalo/Facebook, `preferredChannel`) trong profile **không được dùng để gửi**. Telegram chỉ dùng cho "service mới" ở cấp khách sạn. Handoff, khẩn cấp, quá SLA không ra ngoài app, nên staff app đóng là không ai biết. Bảng `notification_deliveries` chỉ ghi kênh `app`. | notifications | Cao |
| C4 | Cron chạy mỗi phút trên **mọi instance**; chống gửi trùng là `findOne` rồi `save`, nên chạy nhiều instance sẽ gửi escalation trùng. Cron chạy tuần tự 4 lượt quét trong cùng 1 tick, lượt quét chậm có thể chồng lên tick sau. | notifications | Trung bình |
| C5 | Rule không có điều kiện nào thì khớp **mọi** event; UI và API không chặn. | `ruleMatches`, `sanitizeRuleInput` | Trung bình |
| C6 | Mỗi event đều đọc lại toàn bộ rule của khách sạn từ DB. | `matchingRules` | Thấp |

## Kế hoạch sửa

### Giai đoạn 0 – Bảo mật (gộp vào đợt bảo mật chung)

1. **A1**:
   - API key chỉ subscribe được **đúng session của chính nó**: bắt buộc có `sessionId`, và session đó phải do API key này tạo (`conversation_sessions.context.apiKeyId`).
   - Stream cả khách sạn chỉ dành cho JWT có `conversation:assist`.
   - Áp dụng tương tự cho SSE `my-session/stream`.
2. **A2**: kênh gửi tới thiết bị của khách chỉ phát `senderType ∈ {staff, ai, system-cho-khách}`, payload qua whitelist (không gửi `meta` nội bộ). Draft chỉ phát cho kênh của staff.
3. **A3**: chuyển `botToken` (và các secret khác) khỏi `hotel.settings` sang kho secret riêng, hoặc cột riêng không bao giờ được serialize. Sau đó đổi token.
4. **A4**: không chèn `userText` vào notification khi hotel tắt `saveConversations`.
5. **A5**: kiểm tra lại token định kỳ hoặc khi hết hạn, rồi ngắt socket.

### Giai đoạn 1 – Human-in-the-loop dùng được trong vận hành thật

1. **B3 – Nhận chat**:
   - Thêm `assignedStaffUserId`/`assignedAt` cho conversation session.
   - Nút "Nhận chat"; nhân viên khác thấy ai đang xử lý; chuyển giao có ghi audit.
   - Tính vào workload trên `/supervisor`.
2. **B1**: câu "đã chuyển cho nhân viên" chỉ gửi **1 lần** khi bắt đầu handoff. Các tin sau chỉ cập nhật cho nhân viên (có thể hiển thị trạng thái "Nhân viên đang trả lời…" trên tablet thay vì gửi tin).
3. **B2 – SLA handoff**:
   - Cấu hình `handoff.responseDueSeconds` theo hotel.
   - Quá hạn mà chưa ai nhận thì leo thang (notification ưu tiên cao cho quản lý, kênh ngoài app) và gửi khách một câu dự phòng (số lễ tân, hoặc hỏi khách có muốn bot hỗ trợ tạm không).
4. **B4**: duyệt draft là thao tác nguyên tử (`UPDATE ... WHERE draftStatus = 'pending'`); draft hết hạn sau N phút hoặc khi lifecycle đóng.
5. **B5**: tin của nhân viên và draft đã duyệt được ghi vào memory hội thoại (role `assistant`, đánh dấu do nhân viên).
6. **B6**: chống trùng theo "đợt handoff" (bắt đầu đến kết thúc), không theo cả phiên.
7. **B7**: tin hệ thống lưu `senderType = 'system'` với `eventType`, text hiển thị được dịch ở UI, không lưu vào `botText`.

### Giai đoạn 2 – Notifications

1. **C1**: tách trạng thái đọc theo người: bảng `notification_reads(notificationId, userId, readAt, archivedAt)`; notification gửi cho bộ phận vẫn là 1 dòng. Notification cần xử lý (handoff, khẩn cấp, SLA) có thêm trạng thái **"đã nhận xử lý"** riêng, khác "đã đọc".
2. **C2**: quét theo điều kiện thời hạn trong SQL (có index), không theo 100 dòng cũ nhất; loại các trạng thái kết thúc khỏi danh sách quét.
3. **C3 – Kênh ngoài app**:
   - Gửi theo `preferredChannel` của profile cho các event ưu tiên cao/khẩn cấp: Telegram trước vì đã có; Zalo OA sau.
   - Push notification cho staff mobile (Expo) nếu app mobile là kênh chính.
   - Mỗi lần gửi ghi một dòng `notification_deliveries` với trạng thái và lỗi; có retry.
4. **C4**: khóa chạy cron (Postgres advisory lock hoặc Redis lock) để chỉ 1 instance quét; chống trùng bằng unique constraint `(submissionId, eventType)`.
5. **C5**: rule bắt buộc có ít nhất `eventType`/`eventTypes`.
6. **C6**: cache rule theo hotel, xóa cache khi sửa rule.

### Cải tiến sau

B8: gợi ý câu trả lời và dịch theo ngôn ngữ của khách cho nhân viên (dùng `LlmService.complete`), nhân viên duyệt trước khi gửi.

## Liên quan

- [session-analytics-review-plan.md](session-analytics-review-plan.md): context, override, memory.
- [scenario-review-plan.md](scenario-review-plan.md): khẩn cấp phải tạo notification ưu tiên cao qua kênh ngoài app.
- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): luồng handoff trong pipeline.
