# Human-in-the-loop WebSocket Realtime

## Mục tiêu

WebSocket là lớp realtime mới cho human-in-the-loop, chạy song song với SSE hiện có. Mục tiêu là chuẩn bị cho realtime hai chiều mạnh hơn giữa tablet, staff và backend mà không phá luồng SSE đang ổn định.

## Nguyên tắc

- SSE vẫn giữ nguyên để tablet/staff hiện tại không bắt buộc đổi ngay.
- WebSocket dùng chung `ConversationRealtimeService`, nên vẫn nhận event từ Redis pub/sub backplane khi backend chạy nhiều instance.
- Nếu không có Redis, backend vẫn fallback về in-memory như trước.
- Tablet/mini app có thể xác thực bằng API key.
- Staff/admin xác thực bằng JWT Bearer và cần quyền `conversation:assist`.
- WebSocket chỉ cho subscribe vào hotel/session hợp lệ, không cho đọc chéo khách sạn.
- **Hạn chế hiện tại (review 2026-12-18):**
  - API key không truyền `sessionId` thì nhận realtime **cả khách sạn**; truyền `sessionId` bất kỳ thì nghe được phiên của khách khác. Tablet giữ API key trên thiết bị nên rủi ro cao.
  - JWT chỉ được kiểm tra một lần khi subscribe.
  - Plan sửa: API key chỉ subscribe đúng session của nó; stream cả khách sạn chỉ cho JWT có `conversation:assist`. Xem [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md) A1, A5.

## Endpoint socket

Namespace:

```txt
/conversation-realtime
```

Client gửi event:

```txt
conversation.subscribe
```

Payload:

```json
{
  "hotelId": "la-passion-premium-cau-go-hotel",
  "sessionId": "session-optional"
}
```

Nếu không truyền `sessionId`, client sẽ nhận realtime tất cả conversation của khách sạn. Hiện điều này áp dụng cho cả API key tablet (xem hạn chế ở trên).

Backend trả event:

```txt
conversation.event
```

Ví dụ data:

```json
{
  "type": "conversation",
  "data": {
    "id": "...",
    "hotelId": "...",
    "sessionId": "...",
    "lang": "vi",
    "userText": "...",
    "botText": "...",
    "meta": {},
    "llmProvider": "ollama",
    "createdAt": "2026-08-26T00:00:00.000Z"
  }
}
```

## Xác thực

### Tablet/API key

Handshake có thể gửi:

```ts
io('/conversation-realtime', {
  auth: { apiKey: VITE_API_KEY },
});
```

Hoặc gửi header `X-API-Key` nếu client/runtime hỗ trợ.

### Staff/admin JWT

Handshake có thể gửi:

```ts
io('/conversation-realtime', {
  auth: { token: accessToken },
});
```

Hoặc gửi header:

```txt
Authorization: Bearer <accessToken>
```

## Luồng hoạt động

```txt
Tablet hoặc staff kết nối socket
→ gửi conversation.subscribe
→ backend validate API key/JWT
→ backend subscribe vào ConversationRealtimeService theo hotel/session
→ conversation mới được AnalyticsService emit
→ Redis pub/sub phát sang các backend instance nếu có
→ socket client nhận conversation.event
```

## Client hiện tại

- `hospitality-tablet` đã ưu tiên kết nối WebSocket cho conversation realtime theo session hiện tại.
- `hospitality-staff` đã ưu tiên kết nối WebSocket cho màn chat tablet live theo khách sạn hoặc session đang chọn.
- Nếu WebSocket connect lỗi hoặc backend/socket chưa sẵn sàng, client tự fallback về SSE endpoint cũ.
- HTTP vẫn dùng để gửi message, đổi bot mode, duyệt draft AI; WebSocket hiện dùng để nhận event realtime an toàn trước.

## Khi nào mở rộng thêm typing/presence/read receipt

Nên mở rộng tiếp trên cùng namespace WebSocket khi cần:

- Staff chat trực tiếp cần realtime hai chiều mượt hơn.
- Tablet cần nhận nhiều loại event cùng lúc: chat, draft, typing, read receipt, assignment.
- Nhiều staff cùng can thiệp một hội thoại.
- Cần presence/online status rõ hơn.

SSE vẫn phù hợp cho giai đoạn nhẹ: chỉ stream message mới theo một chiều server → client.
