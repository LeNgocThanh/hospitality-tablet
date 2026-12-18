# Session và Analytics – Kết quả review code và kế hoạch sửa

Trạng thái: **đã review, chưa code**. Phạm vi gồm:
- `libs/shared/src/session/session.service.ts` (memory hội thoại cho LLM, Redis/in-memory);
- `libs/analytics` (`conversation_sessions`/lifecycle, `conversations`, `conversation_surveys`, stats);
- `apps/gateway/src/lifecycle/lifecycle.service.ts` (cron đóng session);
- các endpoint `/v1/session/*` và chỗ orchestrator gọi analytics.

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt (đánh số Q1–Q30): [review-summary-and-decisions.md](review-summary-and-decisions.md).

Ký hiệu: ✅ = đã kiểm tra trực tiếp trong code (luồng dữ liệu cụ thể).

## A. Bảo mật và quyền riêng tư

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | ✅ **Lộ secret qua context của session.** Mỗi lượt chat, orchestrator đưa **toàn bộ `hotel.settings`** vào `sourceContext`, và `touchConversation` lưu vào `conversation_sessions.context`. Trong `settings` có `restaurant.vietqr.webhookSecret`, `laundry.vietqr.*`, cấu hình Google Sheets, prompt nội bộ… Endpoint staff `listRecentSessions`/`listHandoffSessions` trả nguyên `context`, nên **secret VietQR tới được staff app**. Ngoài ra settings bị nhân bản vào mọi dòng session. | orchestrator `sourceContext`, `analytics.touchConversation`, `staff.controller.ts` dòng 170, 184 | Rất cao |
| A2 | Hotel tắt `saveConversations` nhưng `touchConversation` vẫn lưu `firstUserText`/`lastUserText`/`lastBotText` vào `summary`, vì orchestrator truyền cứng `saveText: true` và summary không kiểm tra cờ này. **Cài đặt quyền riêng tư bị vô hiệu.** | orchestrator dòng 85–92, 252–277; `touchConversation` | Rất cao |
| A3 | Memory hội thoại trong Redis/in-memory chỉ có khóa `sessionId`, không gắn với hotel hay API key. `GET /v1/session/:sessionId` và `DELETE /v1/session/:sessionId` cho **bất kỳ API key nào** xem số lượt hoặc xóa memory của session bất kỳ, kể cả của khách sạn khác. `sessionId` do client tự đặt. | `session.service.ts`, `voice-chat.controller.ts` dòng 701–715 | Cao |
| A4 | Bảng `conversations` không có chính sách lưu trữ: text hội thoại (dữ liệu cá nhân) tăng mãi, không có cấu hình xóa sau N ngày. | analytics | Trung bình |

## B. Lỗi logic lifecycle và memory

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| B1 | ✅ **Staff chuyển chế độ bot bị mất sau một tin nhắn của khách.** `touchConversation` ghi đè cả `context` bằng `sourceContext`. Trong đó khóa là `botOperationOverride`, còn khóa mà code đọc là `botOperationModeOverride`. Diễn biến: staff bật override (ví dụ `human_full`), tin tiếp theo của khách vẫn đúng mode, nhưng sau đó override bị xóa và **bot tự trả lời lại**. Cờ `handoffNotification` (chống gửi notification trùng) cũng bị xóa theo, nên mỗi lượt có thể gửi lại notification handoff. | `touchConversation` dòng 68, orchestrator dòng 76–84 | Rất cao |
| B2 | `touchConversation` được gọi **2 lần mỗi lượt** (trước và sau khi trả lời), nên `turns` tăng gấp đôi. Báo cáo số lượt và thống kê bị sai. | orchestrator | Cao |
| B3 | `queueSurvey` chạy sau **mỗi** câu trả lời, nên `surveyStatus` thành `sent` ngay từ lượt đầu tiên, trong khi theo thiết kế survey gửi khi **đóng** lifecycle. `surveySentAt` sai, và lúc đóng session `queueSurvey` không còn tác dụng. | orchestrator `finally`, `closeSession` | Cao |
| B4 | Memory in-memory **không kiểm tra hết hạn khi đọc**; dọn dẹp chỉ chạy khi có trên 100 session. Ít khách thì history, summary, tags cũ vẫn được trả về cho lượt sau dù đã quá 30 phút. | `session.service.ts` `getHistory`/`_cleanupMemStore` | Cao |
| B5 | Lỗi Redis lúc đang chạy: `getHistory` và `appendHistory` không bọc try/catch trong orchestrator. Redis chập chờn thì khách nhận 500, kể cả khi LLM đã trả lời xong. Redis lỗi lúc khởi động thì dùng in-memory mãi, không kết nối lại. Chạy nhiều instance thì mỗi instance có memory riêng. | session service, orchestrator | Cao |
| B6 | Thời hạn không khớp nhau: memory Redis cố định 30 phút, cron đóng lifecycle theo `VOICE_BOT_IDLE_TIMEOUT_MS` (mặc định 10 phút). `MAX_HISTORY = 10` cố định, nên setting `llmContext.maxConversationMessages` của hotel không thể lớn hơn 10. | session, lifecycle | Trung bình |
| B7 | Request bị lỗi thì session bị `markIdle(..., 'unknown')`: một lỗi kỹ thuật làm session chuyển sang idle. | orchestrator `finally` | Trung bình |
| B8 | Mọi thao tác lifecycle là `findOne` rồi `save` (đọc–sửa–ghi): hai request đồng thời làm mất cập nhật. Hai tin đầu tiên đến cùng lúc thì một lần insert vi phạm unique `(hotelId, sessionId)` và bị `.catch(() => {})` nuốt. `appendHistory` cũng đọc–sửa–ghi. | analytics, session | Trung bình |
| B9 | `closeExpiredSessions` lấy 200 dòng cũ nhất có status active/idle (điều kiện `>= epoch` vô nghĩa) rồi mới lọc theo cutoff trong bộ nhớ, và `save` từng dòng một. Nên lọc ngay trong SQL bằng `lastActivityAt < cutoff` và `UPDATE` một lần. | analytics | Thấp |

## C. Số liệu thống kê

| # | Vấn đề | Mức |
|---|---|---|
| C1 | `byDay` nhóm theo `DATE(createdAt)` theo múi giờ của DB (UTC), không theo múi giờ khách sạn, nên ở Việt Nam (+7) số liệu theo ngày lệch 7 giờ. `byDay` còn bỏ qua khoảng `from/to` mà luôn lấy 7 ngày gần nhất. | Trung bình |
| C2 | `llmDurationMs = total − stt − tts`, gồm cả RAG, live API, DB, nên không phải thời gian LLM thật. `ttsProvider` ghi cứng `'piper'`. | Trung bình |
| C3 | `getConversations` không giới hạn `limit`; tìm kiếm `ILIKE '%...%'` trên text không có index. | Thấp |
| C4 | Kiểm tra `score` của survey: `Number(body.score ?? 0)` không giới hạn khoảng 1–5, nên client gửi điểm tùy ý; không gửi điểm thì là 0 và kích hoạt cảnh báo "survey thấp". | Trung bình |

## Kế hoạch sửa

### Giai đoạn 0 – Bảo mật và quyền riêng tư (làm đầu tiên)

1. **A1**:
   - Không đưa `hotelSettings` vào context session. Context chỉ gồm các trường cần cho vận hành: apiKey id/label/type, phòng/bàn, ngôn ngữ, botMode override, trạng thái handoff.
   - Endpoint staff trả context qua whitelist.
   - Viết script dọn `context.hotelSettings` khỏi các dòng `conversation_sessions` hiện có.
   - **Đổi `webhookSecret` VietQR** của các khách sạn đã bị lộ.
2. **A2**: tôn trọng `saveConversations` ở mọi nơi lưu text (summary của session, webhook `conversation.created`, realtime emit).
3. **A3**:
   - Khóa memory gồm `hotelId` (và apiKeyId): `vbot:session:{hotelId}:{sessionId}`.
   - Các endpoint `/v1/session/*` lấy `hotelId` từ API key.
   - `sessionId` do server cấp, hoặc ít nhất gắn với apiKey lúc tạo; request với sessionId thuộc apiKey khác thì từ chối.
4. **A4**: cấu hình `conversationRetentionDays` theo hotel, **mặc định 30 ngày** (đã chốt Q5), cron xóa hoặc ẩn danh text cũ. Xóa hẳn hay ẩn danh: chờ Q19, đề xuất ẩn danh.

### Giai đoạn 1 – Đúng lifecycle và memory

1. **B1**:
   - `touchConversation` **merge** context theo whitelist thay vì ghi đè.
   - Thống nhất một tên khóa `botOperationModeOverride`.
   - Test: staff override, rồi 3 tin của khách, override vẫn còn; handoff notification chỉ gửi 1 lần.
2. **B2**: mỗi lượt cập nhật lifecycle **một lần** (đầu lượt: `lastActivityAt`/status; cuối lượt: summary, không tăng `turns`).
3. **B3**: chỉ `queueSurvey` khi lifecycle đóng (close thủ công hoặc hết hạn idle); cron đóng session cũng gọi `queueSurvey`.
4. **B4**: in-memory kiểm tra `updatedAt` khi đọc, hết hạn thì trả rỗng; dọn định kỳ theo timer, không phụ thuộc ngưỡng 100.
5. **B5**: mọi thao tác session trong orchestrator lỗi thì log và tiếp tục (memory không phải điều kiện bắt buộc để trả lời); Redis tự kết nối lại; health check báo rõ đang dùng in-memory.
6. **B6**: một cấu hình thời hạn chung: memory hết hạn cùng lúc lifecycle đóng (cron đã clear memory khi đóng). `MAX_HISTORY` đọc từ setting của hotel, có trần.
7. **B7**: lỗi kỹ thuật không đổi status lifecycle, chỉ ghi `hadError` vào conversation.
8. **B8**: dùng `INSERT ... ON CONFLICT DO UPDATE` cho lifecycle; `appendHistory` dùng Redis list (`RPUSH` + `LTRIM`) cho nguyên tử.
9. **B9**: `closeExpiredSessions` lọc trong SQL và cập nhật hàng loạt.
10. **C4**: kiểm tra `score` là số nguyên 1–5; thiếu điểm thì không gửi cảnh báo.

### Giai đoạn 2 – Thống kê chính xác

1. **C1**: nhóm theo ngày bằng `AT TIME ZONE` của khách sạn; `byDay` dùng đúng `from/to`.
2. **C2**: orchestrator đo và ghi riêng thời gian STT, RAG, LLM, TTS và provider thật vào `meta`, sau đó lưu vào cột của `conversations`. Việc này liên quan plan STT/TTS (giai đoạn 2 mục 4).
3. **C3**: giới hạn `limit` tối đa 100; nếu cần tìm kiếm nhiều thì thêm index `pg_trgm`.

## Liên quan

- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): `sourceContext`, các lần gọi `touchConversation`/`queueSurvey` nằm trong orchestrator; sửa cùng đợt tách pipeline.
- [stt-tts-review-plan.md](stt-tts-review-plan.md): đo thời gian STT/TTS.
- [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md): handoff, staff chat, override bot mode.
- [rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md): phạm vi khách sạn (A3), secret trong settings (B6).
- [hotel-service-registry-review-plan.md](hotel-service-registry-review-plan.md) B4: tablet cố định trong phòng (Q21), nên cần thêm **lượt lưu trú (`stayId`)**. Khi kết thúc lượt lưu trú: đóng lifecycle, xóa session memory, và dữ liệu khách cũ không còn hiện trên tablet. Khóa memory nên gồm `stayId`.
