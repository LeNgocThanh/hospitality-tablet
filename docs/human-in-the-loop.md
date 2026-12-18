# Human-in-the-loop cho bot khách

## Mục tiêu

Cho phép khách sạn chọn mức độ dùng LLM theo từng khách sạn và cho phép staff override theo từng conversation khi cần hỗ trợ trực tiếp:

- `ai_full`: bot tự trả lời như hiện tại.
- `human_full`: tắt LLM trả lời khách, chuyển hội thoại cho nhân viên.
- `hybrid_forms_auto`: các luồng chắc chắn như mở form dịch vụ/mini-app vẫn tự động, chat thường chuyển nhân viên.
- `ai_suggest_human_approve`: AI tạo nháp, khách nhận thông báo chuyển nhân viên, staff duyệt/sửa/bỏ nháp trước khi gửi.

## Nguyên tắc

- Không tách khỏi lifecycle/conversations hiện có.
- Mọi tin nhắn khách, AI, system và staff đều nằm trong cùng session/lifecycle.
- Staff app chỉ hiển thị/can thiệp các lifecycle còn live: `active`, `idle` hoặc `reopened`.
- `idle` vẫn là phiên live vì khách có thể đang im lặng/chưa chat tiếp; chỉ `closed` mới rời khỏi màn live.
- Quyền can thiệp chat là quyền riêng `conversation:assist`; không dùng ké quyền đọc service/mini-app.
- `conversations.meta` lưu dấu vết:
  - `senderType`: `ai`, `ai_draft`, `staff`, `system`.
  - `botMode`: mode đang vận hành.
  - `llmModel`: model LLM nếu câu trả lời do LLM sinh.
  - `handoffRequired`, `handoffReason`: đánh dấu cần người hỗ trợ.
- Khi staff trả lời, hệ thống log event vào conversation để admin vẫn xem được đầy đủ lịch sử.
- Thứ tự lấy mode: override theo session/lifecycle → cấu hình API key/tablet → hotel settings.
- Override theo session được lưu ở `conversation_sessions.context.botOperationModeOverride`, không tạo lifecycle mới. Lưu ý: hiện mỗi lượt chat của khách ghi đè `context`, nên override **bị mất sau 1 tin của khách** (xem "Hạn chế đã biết").

## Luồng hiện tại

### AI đầy đủ

```txt
Khách chat/voice
→ STT nếu có audio
→ routing mini-app/service/live API/scenario/RAG
→ LLM trả lời nếu cần
→ lưu conversation với senderType=ai/system
```

### Người trực tiếp

```txt
Khách chat/voice
→ STT nếu có audio
→ lưu câu khách
→ trả lời system: nhân viên sẽ hỗ trợ
→ đánh dấu handoffRequired=true
→ nhân viên có thể gửi reply qua staff endpoint
```

### Hybrid form tự động

```txt
Khách chat/voice
→ nếu match chắc service/mini-app: trả CTA mở form/app
→ nếu không match chắc: chuyển nhân viên
→ mọi event vẫn lưu cùng lifecycle
```

### AI draft cần duyệt

```txt
Khách chat/voice
→ Orchestrator vẫn chạy routing/RAG/LLM để tạo câu trả lời nháp
→ Lưu draft vào conversations với senderType=ai_draft và draftStatus=pending
→ Tablet chỉ hiển thị thông báo đã chuyển nhân viên, UI không hiện draft (lưu ý: hiện event draft vẫn được phát tới kênh realtime của session mà tablet đang nghe, xem "Hạn chế đã biết")
→ Staff mở tab Chat khách
→ Staff có thể xem “Cần hỗ trợ” hoặc “Tất cả chat tablet”
→ Staff có thể đổi chế độ trả lời của từng conversation
→ Staff chọn Gửi, Sửa rồi gửi hoặc Bỏ qua
→ Nếu gửi, hệ thống log message senderType=staff vào cùng lifecycle
→ Tablet nhận event SSE và hiển thị tin nhắn staff gần realtime
```

### Override một conversation

```txt
Staff có quyền `conversation:assist` mở “Tất cả chat tablet”
→ Chọn một session/conversation
→ Chọn chế độ trả lời:
   - Theo mặc định
   - LLM tự động
   - Tắt LLM - staff trả lời
   - Hybrid form/app tự động
   - AI nháp - staff duyệt
→ Backend lưu override vào lifecycle context
→ Lượt chat tiếp theo của tablet dùng mode override này
→ Nếu lifecycle đã end/closed, backend từ chối can thiệp bằng `CONVERSATION_NOT_LIVE`
```

## API đã có

- Admin cấu hình mode trong hotel settings bằng `botOperationMode`.
- Staff gửi tin nhắn vào session:
  - `POST /v1/staff/me/conversations/:sessionId/messages`
- Staff xem hội thoại cần hỗ trợ:
  - `GET /v1/staff/me/conversations/handoff`
- Staff xem tất cả hội thoại tablet gần đây:
  - `GET /v1/staff/me/conversations`
- Staff đọc tin nhắn trong một session:
  - `GET /v1/staff/me/conversations/:sessionId/messages`
- Staff duyệt/sửa/bỏ AI draft:
  - `PATCH /v1/staff/me/conversations/:sessionId/drafts/:draftId`
- Staff bật/tắt/đổi mode bot cho một session:
  - `PATCH /v1/staff/me/conversations/:sessionId/bot-mode`
- Tablet lấy lại conversation theo session hiện tại:
  - `GET /v1/hotel/conversations/my-session?sessionId=...`
- Tablet stream realtime conversation theo session hiện tại:
  - `GET /v1/hotel/conversations/my-session/stream?sessionId=...`
- Staff stream realtime conversation theo khách sạn hoặc session:
  - `GET /v1/staff/me/conversations/stream?hotelSlug=...`
  - `GET /v1/staff/me/conversations/stream?hotelSlug=...&sessionId=...`

## Realtime hiện tại

- Backend dùng `ConversationRealtimeService` với SSE cho tablet/staff.
- Nếu có `REDIS_URL` và không set `CONVERSATION_REALTIME_BACKPLANE=memory`, service dùng Redis pub/sub làm backplane để chạy được nhiều backend instance.
- Nếu chưa cấu hình Redis hoặc Redis lỗi lúc khởi động, service tự fallback về in-memory event bus như trước.
- Mỗi khi `AnalyticsService` lưu hoặc cập nhật một row `conversations`, event được emit ra SSE.
- Tablet dùng SSE theo đúng session hiện tại, có `X-API-Key` header qua `fetch` stream.
- Staff dùng SSE theo hotel bằng JWT Bearer header qua `fetch` stream.
- Client có auto-reconnect nhẹ sau 3 giây nếu stream bị đứt.
- Khi chạy nhiều backend instance sau load balancer, Redis pub/sub giúp instance nhận event dù request chat/staff reply xảy ra ở instance khác.
- Khi phát sinh `handoffRequired=true`, backend tạo notification `conversation.handoff_required` cho staff theo rule, fallback về bộ phận `frontdesk`.

## Cấu hình Redis backplane

```env
REDIS_URL=redis://localhost:6379
CONVERSATION_REALTIME_BACKPLANE=redis
```

Ghi chú:

- `CONVERSATION_REALTIME_BACKPLANE=memory` ép hệ thống dùng in-memory, phù hợp local/dev đơn instance.
- Nếu chỉ có `REDIS_URL`, backend sẽ ưu tiên Redis.
- SSE endpoint không đổi, frontend tablet/staff không cần đổi client.

## Việc làm tiếp

- Platform/Admin gán `conversation:assist` cho đúng role hoặc membership cần trực chat khách.
- WebSocket đã được thêm song song với SSE, xem `human-in-the-loop-websocket.md`.

## Hạn chế đã biết (review 2026-12-18)

Chi tiết và kế hoạch sửa: [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md) và [session-analytics-review-plan.md](session-analytics-review-plan.md) B1.

Bảo mật:
- API key của tablet subscribe được realtime của **cả khách sạn**, hoặc của session bất kỳ.
- Event `ai_draft` (kèm `meta` nội bộ) được phát tới kênh session mà tablet nghe.

Vận hành:
- Override bot mode của staff mất sau 1 tin của khách, vì context bị ghi đè và lệch tên khóa `botOperationOverride`/`botOperationModeOverride`.
- Ở `human_full`, **mỗi** tin của khách đều nhận lại câu "đã chuyển cho nhân viên".
- Không có SLA cho handoff. Không có người phụ trách hội thoại ("nhận chat"). Nhiều nhân viên có thể cùng trả lời một khách.
- Duyệt draft không kiểm tra `draftStatus = pending`, nên duyệt 2 lần thì khách nhận 2 tin.
- Tin của nhân viên không được ghi vào memory hội thoại, nên bot không biết nhân viên đã nói gì.
