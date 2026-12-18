# LLM và Orchestrator – Kết quả review code và kế hoạch sửa

Trạng thái: **đã review, chưa code**. Phạm vi gồm `libs/llm` (service và các provider Ollama, Gemini, Fallback), `apps/gateway/src/orchestrator/orchestrator.service.ts` (1962 dòng) và controller `voice-chat`. Ưu tiên ngôn ngữ theo [stt-tts-review-plan.md](stt-tts-review-plan.md): Việt và English trước.

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt (đánh số Q1–Q30): [review-summary-and-decisions.md](review-summary-and-decisions.md).

Ký hiệu: ✅ = đã chạy thử để xác nhận, không phải chỉ suy luận khi đọc code.

## A. Định tuyến câu hỏi – lỗi ảnh hưởng trực tiếp tới khách

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | `_matchActionRoute` trả `null` khi không có mini-app nào khớp, **trước khi** xét service. Vì vậy trigger của service gần như không bao giờ mở form, trừ khi câu cũng khớp keyword của một mini-app. | `orchestrator.service.ts` dòng 797 | Rất cao |
| A2 | ✅ Regex tiếng Việt có dấu dùng `\b` không hoạt động. `\b` của JS chỉ hiểu ký tự ASCII, nên các từ bắt đầu hoặc kết thúc bằng chữ có dấu không khớp: "tỷ giá", "ăn tối", "giá", "giờ bây giờ", "đổi tiền", "đóng cửa"… Hậu quả: tỷ giá, bữa ăn, giờ… hỏi bằng tiếng Việt có dấu không vào live API. | `_isFxQuery`, `_isTimeQuery`, `_detectMealPeriod`, `_isRestaurantMenuQuery`, `_isHotelEventTimeQuery`… | Rất cao |
| A3 | ✅ `_isRoomPriceContext` khớp mọi câu có `room`/`giá`/`phong`. Khi khớp, toàn bộ dynamic facts bị bỏ qua, **kể cả phần mở service/mini-app**. Ví dụ khách nói "room service", "clean my room" thì không mở được form. | dòng 656–662, 1218 | Cao |
| A4 | Chat bằng text không nhận diện ngôn ngữ: `lang = preferredLang ?? 'vi'`. UI đang để tiếng Việt mà khách gõ tiếng Anh thì LLM vẫn bị ép trả lời tiếng Việt. | `handleVoiceChat` dòng 67–71 | Cao |
| A5 | Câu trả lời thời tiết bằng tiếng Anh lại chứa mô tả tiếng Việt, vì `_mapWeatherCode` chỉ trả tiếng Việt. Ví dụ: "Current weather in X: trời quang". | dòng 1508, 1721 | Cao |
| A6 | `_runLiveRules`: rule đầu tiên lỗi mà có `defaultValue`/`noDataMessage` thì trả luôn thông báo đó, không thử rule tiếp theo. Thứ tự fallback admin cấu hình bị vô hiệu. | dòng 1454–1469 | Trung bình |
| A7 | Tách số tiền FX sai: "1.000.000 VND" được hiểu là 1. Token `SÁNG` (buổi sáng) bị coi như "sang" (đổi sang). | `_parseFxQuery` | Trung bình |
| A8 | Lỗi mạng hoặc timeout khi gọi weather/FX không được bắt, ném lên tới `handleVoiceChat`, nên khách nhận lỗi 500 thay vì câu fallback. | `_fetchOpenMeteo*`, `_fetchOpenErRate`, `_fetchFrankfurterRate` | Trung bình |

## B. Cách dùng LLM – độ trễ và độ ổn định

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| B1 | Client Ollama (OpenAI SDK) không đặt `timeout`; mặc định của SDK là 10 phút và tự retry 2 lần. Ollama treo thì request của khách treo theo. | `ollama.provider.ts` | Rất cao |
| B2 | Một lượt chat gọi LLM tới 3–4 lần trên một Ollama chỉ có 1 GPU: chuẩn hóa transcript (voice), `parseQuestion` (**mọi tin nhắn**), câu trả lời chính, tóm tắt session. Riêng `parseQuestion` gần như vô ích vì intent của nó bị lọc lại bằng regex (`_isExplicitDynamicIntent`); nó chỉ còn đóng góp cờ `needsClarification`. | `_handleDynamicFacts` dòng 669, `_refreshSessionMemory` | Cao |
| B3 | Mọi lần gọi đều dùng `temperature: 0.7`, `max_tokens: 512`, kể cả các tác vụ cần trả JSON (parser, tóm tắt). Không có tùy chọn theo từng lần gọi (temperature, max tokens, `format: json`). | `ollama.provider.ts`, `llm.service.ts` | Cao |
| B4 | Tóm tắt và memory tags được chèn thành message `system` ở **đầu** history, sau đó `llm.chat` cắt `history.slice(-6)`. Khi hội thoại có từ 6 message trở lên, tóm tắt bị cắt mất, nên memory không bao giờ tới được LLM. Gemini cũng chỉ giữ message system đầu tiên. | dòng 187–196, `llm.service.ts` dòng 37–41 | Cao |
| B5 | Tóm tắt session và chuẩn hóa transcript gọi qua `llm.chat()`, tức là kèm system prompt của trợ lý khách sạn. Kết quả có thể thành câu trả lời thay vì bản tóm tắt. | `_refreshSessionMemory`, `_normalizeTranscript` | Cao |
| B6 | LLM hoặc Ollama lỗi thì khách nhận lỗi 500, không có câu xin lỗi hay chuyển cho nhân viên. | `handleVoiceChat` catch | Cao |
| B7 | RAG và LLM luôn chạy trước rồi scenario mới chạy; nếu scenario thay câu trả lời thì lượt gọi LLM bị lãng phí. Các bước đọc hotel, lifecycle, history, summary, tags, context đều `await` tuần tự, có thể chạy song song. | `handleVoiceChat` | Trung bình |
| B8 | Fallback LLM: khi timeout không abort request tới primary, nên Ollama vẫn chạy tiếp và chiếm GPU. | `fallback-llm.provider.ts` | Trung bình |
| B9 | Gemini: history phải bắt đầu bằng role `user` (history cắt ngang có thể bắt đầu bằng `model` và gây lỗi); safety đặt `BLOCK_NONE` cho bot trả lời khách; model mặc định `gemini-1.5-flash` đã ngừng hoạt động; SDK `@google/generative-ai` đã bị thay bằng `@google/genai`. | `gemini.provider.ts`, `ai.config.ts` | Trung bình |
| B10 | System prompt mặc định ghi "respond in the same language as the user", mâu thuẫn với dòng "Respond in language: ${lang}" được thêm vào sau. | `ai.config.ts`, `_buildSystemPrompt` | Thấp |

## C. Cấu trúc code và tính nhất quán

| # | Vấn đề | Mức |
|---|---|---|
| C1 | `handleVoiceChatDryRun` là bản sao rút gọn của pipeline thật: không xét `botMode`/hybrid, không dùng summary/tags. Bot Quality vì vậy không kiểm tra đúng luồng mà khách thật đi qua, và hai bản sẽ lệch nhau dần. | Cao |
| C2 | Chỉ nhánh LLM ghi vào session history. Câu trả lời từ rule, live API, mở form/mini-app không được lưu, nên lượt sau LLM không biết bot vừa nói gì. | Cao |
| C3 | ✅ Test của orchestrator **không compile** (constructor nhận 12 tham số, test chỉ truyền 10). Orchestrator hiện không có test nào thực sự chạy. | Cao |
| C4 | Context hoạt động gần đây chỉ gồm service, food-order, laundry; thiếu transport, maintenance, lost-found, trong khi docs ghi là có. Nên lấy qua Mini App Adapter. | Trung bình |
| C5 | Mỗi tin nhắn đều đọc mini-app catalog, services, live APIs từ DB (có lúc 2 lần), và gọi Open-Meteo/geocoding/FX mà không cache. | Trung bình |
| C6 | Phần dựng response bị lặp khoảng 6 lần; file dài 1962 dòng gom routing, live facts, menu nhà hàng, context và format vào một chỗ. | Trung bình |
| C7 | Có code chết: `_matchMiniAppRoute`, `_fetchExchangeRate`, `_getConfigBlock(s)`. Có nhiều ternary vô nghĩa kiểu `lang === 'vi' ? X : X`. | Thấp |
| C8 | `_phrase`, format ngày giờ, thời tiết, menu chỉ có vi/en; các ngôn ngữ khác rơi về English. Chấp nhận được ở giai đoạn này, chỉ ghi lại để làm ở giai đoạn zh/ja. | Thấp |

## D. Bảo mật

| # | Vấn đề | Mức |
|---|---|---|
| D1 | `/v1/chat` và `/v1/chat/audio` dùng `dto.hotelId \|\| req.user.hotelId`. Một API key của khách sạn A có thể gửi `hotelId` của khách sạn B, rồi chat bằng RAG/service của B và ghi conversation vào B. Phải luôn lấy `hotelId` từ API key. | Rất cao |
| D2 | `sessionId` do client tự đặt và không gắn với hotel/API key. Sẽ kiểm tra kỹ khi review module session/analytics. | Ghi chú |

## Kế hoạch sửa

### Giai đoạn 0 – Lưới an toàn (làm đầu tiên)

1. Sửa D1: chat chỉ lấy `hotelId` từ API key; nếu `hotelId` trong body khác thì trả 403.
2. Sửa test orchestrator cho compile lại (C3).
3. Thêm **bảng test định tuyến vi/en**: khoảng 40–60 câu mẫu, mỗi câu kèm nguồn kỳ vọng (`service` / `mini_app` / `live_api:weather|fx|time|date` / `restaurant_menu` / `rag_llm`). Gồm câu có dấu, không dấu và tiếng Anh. Các phase sau phải giữ bảng này luôn pass.

### Giai đoạn 1 – Định tuyến đúng cho tiếng Việt và English

1. A1: xét mini-app và service cùng lúc, chọn theo priority. **Cảnh báo:** chỉ làm cùng lúc với bộ so khớp theo token ([hotel-service-registry A1–A3](hotel-service-registry-review-plan.md)). Nếu không, trigger `hỏng` sẽ khớp mọi câu có "không".
2. A2: chuẩn hóa text một lần (bỏ dấu, `đ` → `d`, lowercase, giống `_normalizeRouteKeyword`), sau đó mọi pattern chỉ viết bản ASCII. Gom các pattern vào một file `intent-patterns.ts` để dễ đọc và test.
3. A3: thu hẹp `_isRoomPriceContext`, chỉ dùng để chặn nhầm FX; không được chặn việc mở service/mini-app.
4. A4: nhận diện vi/en cho text chat bằng heuristic (dấu tiếng Việt, từ phổ biến). `preferredLang` chỉ là gợi ý khi câu quá ngắn hoặc mơ hồ.
5. A5, A8: thời tiết có bản dịch vi/en; mọi lời gọi live API bọc try/catch, lỗi thì trả câu fallback.
6. A6: thử hết các rule theo priority trước, sau cùng mới trả `noDataMessage`.
7. A7: tách số theo kiểu Việt Nam (`1.000.000`, `1,5`, "1 triệu", "500k") và bỏ token `SÁNG`.
8. C2: mọi loại câu trả lời (rule, live, action route, handoff) đều ghi vào session history.

### Giai đoạn 2 – LLM nhanh và ổn định hơn

1. B1: đặt timeout cho Ollama (ví dụ `LLM_TIMEOUT_MS=30000`), `maxRetries: 0` hoặc 1, hỗ trợ `AbortSignal`.
2. B3: `LlmService` có thêm các hàm riêng:
   - `chat()` cho câu trả lời khách;
   - `complete()`/`json()` cho tác vụ nội bộ: không kèm system prompt trợ lý, `temperature` thấp, `format: json` với Ollama, `max_tokens` theo tác vụ.
3. B2, B5:
   - Bỏ `parseQuestion` trên mọi tin nhắn. Nếu còn cần `needsClarification`, chỉ gọi khi regex phát hiện từ 2 intent trở lên.
   - Chuẩn hóa transcript chuyển sang `json()`/`complete()` và chỉ chạy khi cần (đã ghi trong plan STT).
   - Tóm tắt session chạy bằng `json()`, cách mỗi N lượt thay vì mọi lượt.
4. B4: gộp summary/tags vào system prompt (một block "Conversation memory"), không đặt chung với history bị cắt.
5. B6: LLM lỗi thì trả câu xin lỗi theo ngôn ngữ và tùy cấu hình đặt `handoffRequired` để nhân viên tiếp nhận.
6. B7: chạy song song các bước đọc dữ liệu; chỉ gọi RAG/LLM khi chắc chắn cần (scenario thay hẳn câu trả lời thì bỏ qua LLM).
7. B10: dọn system prompt mặc định.

### Giai đoạn 3 – Tách cấu trúc orchestrator

1. C1, C6: một pipeline duy nhất với `context.dryRun`. Dry-run tắt các tác dụng phụ (ghi DB, webhook, notification, session) nhưng đi **đúng** các nhánh của luồng thật. Bot Quality và replay admin cùng dùng pipeline này.
2. Tách file theo trách nhiệm:
   - `routing/` (action route, intent patterns, priority);
   - `live-facts/` (time/date, weather, fx);
   - `restaurant-menu`;
   - `llm-context-builder`;
   - `response-builder`;
   - `orchestrator.service.ts` chỉ còn điều phối.
3. C5: cache ngắn hạn (30–60 giây) cho catalog, services, live APIs của từng hotel; cache 10–15 phút cho kết quả weather/FX và geocoding.
4. C4: context hoạt động gần đây lấy qua Mini App Adapter để đủ mọi mini-app.
5. C7: xóa code chết.

### Giai đoạn 4 – Cloud fallback

1. B8: abort request tới primary khi chuyển sang fallback.
2. B9: chuyển sang `@google/genai`, sửa thứ tự role trong history, đặt safety mức hợp lý, cập nhật model mặc định, `isAvailable()` không gọi model thật.

### Giai đoạn 5 – Tiếng Trung và tiếng Nhật (sau này)

C8: thêm phrase, format ngày giờ, thời tiết, menu cho zh/ja; mở rộng bảng test định tuyến.

## Liên quan

- [stt-tts-review-plan.md](stt-tts-review-plan.md): chuẩn hóa transcript, `_resolveTtsLang`, `_stripForTts` thuộc plan STT/TTS. Khi code nên làm cùng Giai đoạn 1–2 của plan này vì chung file orchestrator.
- Các plan đã review sau plan này:
  - [rag-review-plan.md](rag-review-plan.md);
  - [scenario-review-plan.md](scenario-review-plan.md);
  - [live-apis-review-plan.md](live-apis-review-plan.md);
  - [session-analytics-review-plan.md](session-analytics-review-plan.md) (liên quan D2);
  - [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md);
  - [rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md) (gốc của D1).
