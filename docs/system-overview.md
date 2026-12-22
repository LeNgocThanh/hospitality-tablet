# Tổng quan hệ thống Hospitality Voice Bot Platform

Tài liệu này tổng hợp bức tranh hiện tại của dự án: các app thành phần, kiến trúc, công nghệ, module lõi và những năng lực đã xây dựng được.

> **Trạng thái review code (2026-12-18):** backend đang được review theo từng module trước khi code tiếp. Các phần STT/TTS, LLM/orchestrator, RAG, Scenario, Live APIs, Session/analytics, Notifications/HITL và RBAC/auth đã review xong. Kết quả, lỗi xuyên suốt, thứ tự sửa và các câu hỏi cần chốt nằm ở [review-summary-and-decisions.md](review-summary-and-decisions.md). Các năng lực ghi "đã làm được" bên dưới có thể còn lỗi; những chỗ quan trọng có ghi chú "hạn chế" kèm link plan.

## 1. Mục tiêu sản phẩm

Ban đầu hệ thống là voice-bot cho khách sạn. Hiện tại đã phát triển thành một nền tảng vận hành hospitality gồm:

- Voice/chat bot cho khách trên tablet.
- Admin quản trị khách sạn, RAG, kịch bản, live APIs, dịch vụ, nhà hàng, báo cáo.
- Platform admin quản lý tenant, user, role, permission, catalog gốc.
- Staff app web/mobile cho nhân viên nhận việc và xử lý yêu cầu/service/order từ mini-app.
- Mini app đặt món/food-order cho khách hoặc QR bàn.
- Mini app giặt là, đặt xe, bảo trì và Lost & Found cho các nghiệp vụ khách sạn mở rộng.
- Backend NestJS làm gateway/API trung tâm, kết nối LLM, RAG, STT, TTS, live APIs, service workflow, restaurant workflow và notification.

Mục tiêu dài hạn: biến voice-bot thành một hệ thống trợ lý vận hành khách sạn, không chỉ trả lời khách mà còn mở form dịch vụ, nhận yêu cầu, điều phối nhân viên, theo dõi SLA, mini app, báo cáo và cải thiện tri thức vận hành.

## 2. Cấu trúc repo

```txt
BEA-Nestjs/
├─ hospitality-voice-bot/       # Backend NestJS monorepo
├─ hospitality-admin/           # Admin khách sạn bằng Next.js
├─ hospitality-platform-admin/  # Platform admin bằng Next.js
├─ hospitality-tablet/          # Tablet guest app bằng Vite React
├─ hospitality-food-order/      # Mini app đặt món bằng Vite React
├─ hospitality-laundry/         # Mini app đặt giặt là bằng Vite React
├─ hospitality-transport/       # Mini app đặt xe/đưa đón bằng Vite React
├─ hospitality-lost-found/      # Mini app thất lạc/tìm thấy đồ
├─ hospitality-staff/           # Staff app bằng Vite React
├─ hospitality-staff-mobile/    # Staff mobile app bằng Expo React Native
├─ packages/ui/                 # Shared UI primitives cho các frontend Vite
├─ voice-bot-infra/             # Infra/deploy VPS
└─ docs/                        # Tài liệu kiến trúc, tính năng, workflow
```

## 3. Các app thành phần

### 3.1 `hospitality-voice-bot`

Backend chính, viết bằng NestJS/TypeScript.

Vai trò:

- Gateway API cho tablet, admin, platform, staff, mini app.
- Điều phối voice/chat pipeline.
- Quản lý khách sạn, API key, service registry, service submissions.
- Quản lý RAG, scenarios, live APIs, restaurant/food-order, laundry, transport.
- Quản lý Bot Quality Test Sets để kiểm tra chất lượng trả lời bằng dry-run.
- Auth/JWT/RBAC/permission guard.
- Notifications, SLA escalation, audit timeline.
- Kết nối LLM/STT/TTS/RAG/vector DB.

Cấu trúc chính:

```txt
hospitality-voice-bot/
├─ apps/
│  ├─ gateway/        # API gateway chính, hiện chứa toàn bộ logic chạy thật
│  ├─ llm-service/    # boilerplate, chưa dùng (LLM chạy trong gateway)
│  ├─ rag-service/    # boilerplate, chưa dùng
│  ├─ stt-service/    # boilerplate, chưa dùng
│  ├─ tts-service/    # boilerplate, chưa dùng
│  └─ hospitality-voice-bot/  # boilerplate mặc định của Nest CLI, chưa dùng
├─ libs/
│  ├─ hotel/          # hotel, API key, service registry, submissions, audit
│  ├─ restaurant/     # food-order, menu, item, combo, bill/session
│  ├─ laundry/        # laundry catalog, price list, order
│  ├─ transport/      # transport concierge, partner, request
│  ├─ maintenance/    # bảo trì, worklog, chi phí, nghiệm thu
│  ├─ lost-found/     # Lost & Found case, task, event
│  ├─ signage/        # tablet signage, playlist, analytics
│  ├─ rag/            # ingest, chunking, query Qdrant
│  ├─ llm/            # provider LLM offline/cloud
│  ├─ stt/            # STT provider offline/cloud
│  ├─ tts/            # TTS provider đa ngôn ngữ
│  ├─ scenario/       # kịch bản, trigger, matcher, executor
│  ├─ analytics/      # thống kê/conversation analytics
│  ├─ webhook/        # webhook outbound
│  ├─ vietqr/         # VietQR, payment transaction, webhook/batch reconcile
│  ├─ expense/        # sổ chi phí, phiếu duyệt chi phí, báo cáo chi phí
│  ├─ (pms/)          # dự kiến, CHƯA có thư mục: PMS connector, guest stay, room context, post charge
│  └─ shared/         # config/session/common types
└─ scripts/           # seed, ingest, test, preflight
```

### 3.2 `hospitality-admin`

Admin theo từng khách sạn, viết bằng Next.js/React/TypeScript.

Trang chính đã có:

- `/hotels/[slug]`: cấu hình khách sạn, API keys, dịch vụ, service registry, SLA, playbook.
- `/knowledge`: quản lý RAG, documents, chunks, clone RAG, health check.
- `/scenarios`: cấu hình kịch bản, trigger, actions, URL/video/form CTA.
- `/signage`: cấu hình màn hình chờ tablet, media quảng cáo, lịch chiếu, CTA và báo cáo hiệu quả.
- `/live-apis`: cấu hình live APIs, ưu tiên, fallback, áp cho khách sạn.
- `/service-submissions`: danh sách yêu cầu dịch vụ, trạng thái, gán người xử lý, SLA.
- `/service-audit`: timeline/audit theo yêu cầu dịch vụ.
- `/supervisor`: radar vận hành realtime theo user/bộ phận/dịch vụ/SLA, workload nhân viên, danh sách việc nhân viên đang nhận, availability và Offwork chờ duyệt.
- `/staff-inbox`: view vận hành cho staff trong admin.
- `/guest-inbox`: tổng hợp hoạt động theo thiết bị/tablet guest.
- `/guest-journeys`: lifecycle/hành trình khách.
- `/restaurant`: quản trị nhà hàng, món, menu, combo, bàn, order, bill, báo cáo.
- `/transport`: quản trị đặt xe/đưa đón, nhà xe, báo giá, trạng thái, thanh toán và báo cáo.
- `/lost-found`: quản trị hồ sơ thất lạc/tìm thấy, task tìm kiếm ngắn hạn, timeline và trạng thái trả đồ.
- `/maintenance`: quản trị ticket bảo trì từ báo lỗi, kiểm tra, duyệt chi phí/vật tư, sửa chữa, nghiệm thu và timeline worklog.
- `/expense-approvals`: duyệt chi phí, xem sổ chi phí và báo cáo chi phí phát sinh.
- `/operations-reports`: báo cáo vận hành theo user/bộ phận/service/mini-app/thời gian.
- `/operations-reports`: có Bot Admin hỏi dashboard bằng text/voice, LLM phân tích Operations Report và module reports theo dataset backend cấp.
- `/wiki-quality`: dashboard kiểm tra chất lượng Internal RAG, Playbook và metadata service.
- `/notifications`: inbox và notification rules.
- `/routing-tests`: test routing/cảnh báo.
- `/bot-quality`: test set chất lượng bot, chạy từng câu bằng dry-run step-by-step.
- `/conversations`: hội thoại/lifecycle/survey.
- `/catalogs`: xem/quản lý catalog gốc tùy phạm vi.

### 3.3 `hospitality-platform-admin`

Platform admin, viết bằng Next.js/React/TypeScript.

Vai trò:

- Quản lý khách sạn/tenant.
- Quản lý user, profile, memberships nhiều khách sạn.
- Quản lý role, permission catalog.
- Quản lý department catalog, service catalog, mini-app catalog.
- Tách phần “gốc nền tảng” khỏi admin khách sạn.

Nguyên tắc:

- Platform quản lý quyền nền tảng, tenant và catalog gốc.
- Hotel admin chỉ quản lý phần thuộc khách sạn trong phạm vi quyền.
- User có thể có quyền platform riêng và membership theo từng khách sạn riêng.

### 3.4 `hospitality-tablet`

Guest tablet app, viết bằng Vite React/TypeScript.

Vai trò:

- Giao diện khách chat/voice với bot.
- Dùng API key để định danh tablet/thiết bị/khách sạn.
- Hỗ trợ đa ngôn ngữ UI.
- Voice input qua STT, text chat, TTS bot reply.
- Mở URL/video từ kịch bản.
- Tự mở màn hình chờ signage khi không tương tác quá thời gian cấu hình.
- Signage có thể chiếu ảnh/video xoay vòng và CTA mở URL, service form hoặc mini-app.
- Mở form dịch vụ động.
- Mở mini app như food-order, laundry, transport, maintenance và Lost & Found.
- Hiển thị yêu cầu dịch vụ/order/case của khách, trạng thái, media preview và hủy khi còn hợp lệ.

### 3.5 `hospitality-food-order`

Mini app đặt món, viết bằng Vite React/TypeScript.

Vai trò:

- Hiển thị menu/món/combo theo khách sạn.
- Đặt món theo QR bàn, tablet hoặc khách online.
- Giỏ hàng nhiều menu.
- Dining session/bill để gom nhiều order, in bill, thanh toán một lần.
- Hỗ trợ trạng thái phục vụ từng order và trạng thái thanh toán riêng.
- Hỗ trợ VietQR tuỳ chọn, pending transaction và đối soát thanh toán.
- Hỗ trợ size/topping/options, bestseller/filter, đa ngôn ngữ UI.
- Mở từ tablet qua Mini App Protocol, ưu tiên `miniAppToken` và fallback `X-API-Key`.
- Gửi event `miniapp.ready`, `food_order.submitted`, `food_order.cancelled`, `miniapp.error` về tablet bằng `postMessage`.

### 3.6 `hospitality-laundry`

Mini app giặt là, viết bằng Vite React/TypeScript.

Vai trò:

- Hiển thị bảng giá giặt là theo loại đồ và loại giặt.
- Tối ưu cho iframe tablet: layout một cột, giỏ hàng sticky dưới đáy và bottom sheet nhập thông tin.
- Cho khách chọn số lượng, nhập phòng/ghi chú và gửi order.
- Mở từ tablet qua Mini App Catalog key `laundry`.
- Gửi event `laundry_order.submitted` về tablet bằng `postMessage`.
- Hỗ trợ VietQR tuỳ chọn theo hotel settings, tạo `payment_transactions` với `targetType='laundry_order'`, webhook/batch reconcile và fallback xác nhận tay trong admin `/laundry`.

### 3.7 `hospitality-maintenance`

Mini app báo lỗi/bảo trì, viết bằng Vite React/TypeScript.

Vai trò:

- Cho khách báo lỗi phòng, thiết bị hoặc khu vực chung.
- Chọn loại lỗi, mức độ, vị trí/phòng, mô tả và upload ảnh/video nếu có.
- Lưu lịch sử ticket theo session/tablet ở localStorage.
- Cho khách hủy ticket khi còn `submitted`.
- Gửi event `maintenance_ticket.submitted` và `maintenance_ticket.cancelled` về tablet bằng `postMessage`.

### 3.8 `hospitality-transport`

Mini app đặt xe/đưa đón, viết bằng Vite React/TypeScript.

Vai trò:

- Cho khách gửi yêu cầu đón sân bay, tiễn sân bay, đi điểm bất kỳ, thuê xe theo giờ/ngày.
- Staff/admin điều phối nhà xe quen, nhập tài xế, biển số, giá nhà xe và giá báo khách.
- Mini app có tab lịch sử hiển thị loại chuyến, thông tin khách, lộ trình, giờ đón/chuyến bay, số khách/hành lý, ghi chú và giá/chi phí.
- Workflow trạng thái dùng Status Catalog domain `transport_request` để kiểm soát thứ tự xử lý.
- Có nhánh báo giá lại: sau `quoted`, nếu khách chưa đồng ý thì chuyển `quote_rejected`, sau đó hủy hoặc quay lại `quote_pending` để deal/tìm nhà xe khác.
- Sau `guest_confirmed`, giá báo khách và giá nhà xe được khóa để bảo toàn thỏa thuận.
- Mọi thao tác trạng thái/báo giá/thanh toán được lưu trong `transport_request_events` kèm actor.

### 3.8.1 `hospitality-lost-found`

Mini app thất lạc/tìm thấy đồ, viết bằng Vite React/TypeScript.

Vai trò:

- Cho khách tạo hồ sơ báo mất đồ hoặc nhặt được đồ.
- Nhập nhóm đồ, tên đồ, mô tả, vị trí/phòng và thông tin liên hệ.
- Upload ảnh/video qua Cloudinary folder `CLOUDINARY_LOST_ITEMS_FOLDER`.
- Xem lịch sử hồ sơ theo session/API key.
- Cho khách hủy hồ sơ khi còn `reported` hoặc `pending_guest_info`.
- Mở từ tablet qua Mini App Catalog key `lost_found`.
- Gửi event `lost_found_case.reported` và `lost_found_case.cancelled` về tablet bằng `postMessage`.

### 3.9 `hospitality-staff`

Staff app, viết bằng Vite React/TypeScript.

Vai trò:

- App nhẹ cho nhân viên.
- Xem việc theo khách sạn/bộ phận.
- Nhận việc service, food-order, laundry-order, transport-request, maintenance-ticket và Lost & Found case; đổi trạng thái và thêm note.
- Báo cáo nhanh service/laundry bằng text/voice: nhân viên nói “đã dọn xong”, “giặt xong”, “đã giao khách” để backend tự parse và cập nhật trạng thái nếu đủ chắc chắn.
- Là maintenance workbench cho kỹ thuật: xem phiếu báo lỗi, SLA, ảnh lỗi, nhận việc, chuyển trạng thái, ghi worklog, vật tư/công và báo cần duyệt chi phí.
- Xem SLA, quá hạn, sắp hạn.
- Xem notification.
- Cập nhật availability: đang nhận việc, bận, sắp nghỉ, offwork, sắp on, đang rỗi.
- Xem playbook xử lý nếu service có cấu hình.
- Profile cá nhân, kênh thông báo, đăng xuất.

### 3.10 `hospitality-staff-mobile`

Staff mobile app, viết bằng Expo React Native/TypeScript và NativeWind.

Vai trò:

- App mobile thật sự cho nhân viên thao tác nhanh trên điện thoại.
- Đăng nhập bằng JWT nội bộ.
- Xem staff inbox, chọn khách sạn, filter việc đang mở/của tôi/SLA/đã xong.
- Xem notification, tra cứu sổ tay Internal RAG và mở rộng card công việc/playbook.
- Nhận việc nhanh từ service và các mini-app.
- Chạy song song với `hospitality-staff`; chưa thay thế web staff app.

## 4. Công nghệ cốt lõi

### Backend

- NestJS 11
- TypeScript
- TypeORM
- PostgreSQL
- JWT + Passport
- RBAC/permission guard
- Nest Schedule cho cron/SLA escalation
- Swagger/OpenAPI
- Axios

### AI/Voice/RAG

- Ollama/offline LLM là hướng chính.
- Có hỗ trợ provider cloud như OpenAI/Gemini khi cần.
- Embedding offline như `bge-m3`.
- Qdrant vector database cho RAG.
- STT offline, có thiết kế fallback cloud.
- TTS đa ngôn ngữ, có xử lý text trước khi đọc để tránh emoji/ký tự thừa.

### Frontend

- Next.js 16 cho admin/platform.
- Vite React cho tablet, staff và các mini app độc lập.
- React 19.
- Tailwind CSS.
- Lucide icons.
- Axios.
- PWA/workbox ở tablet/food-order.

### Infra

- `voice-bot-infra` dành cho triển khai VPS.
- PostgreSQL/Qdrant/Ollama/STT/TTS có thể chạy local hoặc trên VPS tùy cấu hình.
- Redis hiện không bắt buộc; hệ thống đã được chỉnh để không phụ thuộc Redis cho login/session cơ bản.

## 5. Các năng lực đã làm được

### 5.1 Voice/chat bot cho khách

- Khách có thể chat hoặc nói bằng giọng nói.
- Voice được STT thành text.
- Có xử lý/wrap lại nội dung STT bằng LLM để giảm lỗi câu chữ trước khi hiểu ý. Hạn chế: bước này đang dùng system prompt của trợ lý khách ([stt-tts-review-plan.md](stt-tts-review-plan.md)).
- Bot tự nhận diện ngôn ngữ, cố gắng trả lời theo ngôn ngữ khách dùng.
- TTS đọc câu trả lời, có nút dừng đọc.
- Tablet có avatar/hiệu ứng bot sinh động theo âm lượng.
- Tablet có UI chọn ngôn ngữ và quick actions.
- Tablet định danh bằng API key tạo từ admin.
- Hotel settings có `botOperationMode` để chọn AI đầy đủ, người trực tiếp, hybrid tự mở form/mini-app hoặc AI draft cần staff duyệt.
- Staff có quyền `conversation:assist` có thể mở “Tất cả chat tablet đang live” và override `botOperationMode` theo từng conversation live để tắt LLM, bật LLM lại, dùng hybrid hoặc AI draft duyệt tay.
- Tablet có Signage idle overlay: khi không tương tác quá `hotel.settings.signage.idleTimeoutSeconds`, tablet chiếu ảnh/video quảng bá và thoát ngay khi khách chạm/nói; event `signage_shown`, `signage_dismissed`, `signage_cta_clicked` được log vào analytics.

### 5.2 Routing câu hỏi thông minh

Hệ thống không chỉ gọi RAG/LLM đơn giản mà có routing nhiều nguồn:

- Hotel settings có `routingPriorities` để chỉnh thứ tự ưu tiên giữa mini-app, service, scenario, live API và RAG.
- Live APIs cho dữ liệu thời gian thực.
- Restaurant API cho câu hỏi menu/món hôm nay.
- Service registry để mở form dịch vụ.
- Scenario/kịch bản để trigger nội dung quảng cáo, CTA, URL/video.
- RAG để trả lời tri thức khách sạn.
- LLM fallback khi không có nguồn dữ liệu chắc chắn.

Đã có xử lý:

- Multi-intent trong câu hỏi.
- Giới hạn khi câu hỏi quá rộng/quá nhiều intent.
- Memory tags theo chủ đề như weather/travel/service.
- LLM context layer: trước khi gọi LLM, backend có thể inject hotel profile, context API key/phòng/bàn và activity gần đây như service, food-order, laundry, transport, maintenance và Lost & Found.
- Hotel settings có `llmSystemPrompt` và `llmContext` để chỉnh prompt riêng, số activity gần nhất, số message history và giới hạn ký tự context.
- Human-in-the-loop: khi `botOperationMode=human_full`, backend không gọi LLM trả lời khách mà đánh dấu handoff; khi `hybrid_forms_auto`, backend vẫn tự mở form/mini-app nếu match chắc; khi `ai_suggest_human_approve`, backend tạo AI draft để staff duyệt/sửa trước khi gửi.
- Khi lifecycle/session kết thúc thủ công hoặc hết hạn idle, session memory/summary/tags bị clear; recent activity context cho LLM mặc định bám theo `sessionId` để tránh kéo ngữ cảnh của chu trình cũ.
- Tránh trigger sai live time khi khách hỏi “check-in time”.
- Ưu tiên dữ liệu thực tế từ mini-app/service/live API trước RAG khi phù hợp.
- Nếu admin đặt RAG ưu tiên hơn scenario, scenario sẽ không chen sửa câu trả lời sau LLM/RAG.

Hạn chế đã biết của routing (chi tiết: [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md)):
- Không có mini-app nào khớp ứng viên thì action route trả về luôn mà không xét service.
- Nhiều regex dùng `\b`, không khớp chữ tiếng Việt có dấu.
- Câu có chữ "room" bị coi là hỏi giá phòng nên bỏ qua action route.
- Text chat lấy ngôn ngữ theo `preferredLang ?? 'vi'`, chưa tự nhận diện.
- `routingPriorities.scenario` không đưa scenario lên trước live API.
- Ollama được gọi không có timeout, và mỗi lượt gọi LLM 3–4 lần.

### 5.3 RAG/Knowledge

- Ingest tài liệu/chunk vào Qdrant.
- Quản lý tài liệu/chunks trong admin.
- Clone RAG sang khách sạn khác hoặc áp cho nhiều khách sạn.
- Xem/filter/paging chunks rõ ràng hơn.
- RAG health/quality check:
  - chunk trùng theo hotelId
  - chunk quá ngắn/quá dài
  - thiếu hotelId
  - lỗi encoding
  - test query theo document/hotel
- RAG improvement loop từ conversations/survey kém.
- Test lại lifecycle mà không lưu như conversation thật.

### 5.3.1 Bot Quality Test Sets

- Có trang `/bot-quality` riêng, không trộn với `/conversations`, `/guest-inbox` hoặc `/guest-journeys`.
- Test case lưu trong bảng `bot_quality_test_cases` theo từng khách sạn.
- Mỗi test case có câu hỏi, ngôn ngữ, nguồn kỳ vọng, câu trả lời kỳ vọng/từ khóa kỳ vọng và metadata.
- Khi chạy test, backend gọi orchestrator bằng dry-run để lấy câu trả lời gần giống chat thật nhưng không lưu conversation thật.
- Dry-run không tạo lifecycle thật, không mở service/order thật, không gửi webhook/notification thật.
- UI chạy từng câu bằng `Run current`, `Run & Next`, `Next`, `Auto run` và `Stop`.
- `Auto run` chạy tuần tự concurrency 1 để tránh làm nặng LLM offline/Ollama.
- Kết quả gần nhất lưu vào `lastResult`, `lastStatus`, `lastRunAt`.
- Check cơ bản gồm source kỳ vọng, keyword kỳ vọng, placeholder/unavailable và lỗi mix ngôn ngữ.

Bot Quality khác Routing Test Center: `/routing-tests` dùng để soi trigger/route dự kiến, còn `/bot-quality` dùng để kiểm tra câu trả lời thực tế bằng dry-run có kiểm soát.

### 5.4 Live APIs

- Cấu hình live APIs thành trang riêng.
- Có bật/tắt, thứ tự ưu tiên. Fallback theo thứ tự **chưa chạy đúng**: rule đầu tiên lỗi mà có no-data message thì trả luôn. Trường `config`/`fallbackTo` của rule chưa được dùng ([live-apis-review-plan.md](live-apis-review-plan.md)).
- Có thể áp cho từng khách sạn hoặc toàn bộ khách sạn.
- Có live APIs cho thời tiết, thời gian/ngày tháng, tỷ giá.
- Weather dùng lat/lng là chính, fallback theo city.
- FX có live API và cấu hình tỷ giá nội bộ.
- Có message “không có dữ liệu” đa ngôn ngữ.
- Lưu ý giấy phép: bản free của Open-Meteo chỉ cho phi thương mại. Tỷ giá trả về là mid-market, không phải giá quầy.

### 5.5 Scenarios/kịch bản

- Kịch bản có trigger keyword, LLM intent, RAG category, always.
- Actions gồm RAG search, LLM generate, set variable, append CTA, webhook call.
- Trigger URL/video từ kịch bản.
- Tablet mở URL/video trong modal, có logic không tự bật lại sau khi người dùng đóng.
- Clone kịch bản sang khách sạn khác.
- Versioning/rollback khi tạo/sửa/import scenario.
- Webhook action chọn được webhook từ registry nội bộ thay vì chỉ nhập URL thô.
- Routing Test Center cảnh báo scenario trigger trùng service/live API.
- Chọn nhiều kịch bản và áp sang khách sạn khác.
- Có xử lý ngôn ngữ output để tránh mix ngôn ngữ. Hạn chế: bước này hiện viết lại gần như mọi câu tiếng Việt, tốn thêm 1 lần LLM.
- Hạn chế quan trọng ([scenario-review-plan.md](scenario-review-plan.md)):
  - keyword so khớp chuỗi con sau khi bỏ dấu, nên "món chay" khớp trigger "cháy" của kịch bản khẩn cấp;
  - kịch bản khẩn cấp chạy sau cùng và không báo nhân viên;
  - IDOR theo `:id`;
  - `webhook_call` nhận URL tự do.

### 5.6 Service Registry và form động

- Dịch vụ của khách sạn được cấu hình bằng service registry.
- Form động theo schema, có field role như `guest_name`, `guest_phone`, `room_number`, `service_date`, `service_time`, `quantity`, `guest_note`.
- Form có đa ngôn ngữ label/placeholder/help text.
- Có select options thân thiện, không bắt admin nhập JSON cho các phần phổ biến.
- Service có trigger nhiều từ/cụm từ.
- Service có thể ẩn/hiện.
- Có lưu riêng từng service.
- Có import JSON và tải JSON mẫu cho service.
- Form submit tạo `service_submission` và lưu payload lịch sử.
- Tablet hiển thị danh sách yêu cầu của khách, chia đang thực hiện/đã kết thúc.
- Khách có thể hủy yêu cầu khi trạng thái còn phù hợp.
- Hạn chế quan trọng ([hotel-service-registry-review-plan.md](hotel-service-registry-review-plan.md)):
  - tablet tự khớp trigger theo chuỗi con, nên "… không?" mở form báo hỏng;
  - tablet thấy service đang tắt và metadata nội bộ;
  - payload không được validate;
  - khách sau thấy yêu cầu của khách trước trên cùng tablet;
  - giờ phục vụ tính theo UTC;
  - xóa service là xóa luôn lịch sử;
  - lưu settings qua admin làm mất `routingPriorities`/`signage`.

### 5.7 SLA, assignment, audit service

- Service có SLA response due, warning before service, urgent, overdue.
- Có cảnh báo quá hạn, sắp hạn.
- Có cron escalation tạo event và notification.
- Có trạng thái current handler/owner qua `assignedUserId`.
- Nếu staff nhận/bắt đầu/hoàn tất việc mà chưa có owner, backend tự claim staff đó là người xử lý hiện tại.
- Có gán/chuyển giao user/bộ phận.
- Timeline audit lưu event theo từng submission.
- `/service-audit` hiển thị timeline theo từng yêu cầu dịch vụ.
- `/operations-reports` báo cáo theo thời gian, bộ phận, user, service, mini-app và SLA.
- `/operations-reports` có Bot Admin để hỏi dữ liệu vận hành bằng text/voice; backend gom dataset report trước, LLM chỉ phân tích dữ liệu đã cấp và trả kèm bằng chứng top rows.
- `/operations-reports` có metric sâu: tổng việc, việc mở, hoàn tất, chưa gán, SLA đã escalation, sắp quá hạn, đang quá hạn, phản hồi trung bình, hoàn tất trung bình, tỷ lệ hoàn tất/hủy/lỗi.
- Mini-app được đưa vào `/operations-reports` qua Mini App Adapter Contract; hiện có adapter cho `food_order`, `laundry`, `transport`, `maintenance` và `lost_found`.
- Drill-down từ report sang `/service-submissions`.
- `/supervisor` gom việc đang mở, việc chưa nhận, sắp/quá SLA, việc xử lý lâu, workload/availability, Offwork chờ duyệt và breakdown theo user/bộ phận/dịch vụ/mini-app.

### 5.8 Service Playbook

- Playbook là addon optional cho từng service.
- Admin cấu hình bằng form, không cần nhập JSON.
- Nội dung gồm summary, checklist, warnings, completion note template.
- Hiển thị trong `/service-submissions`.
- Hiển thị trong staff app khi nhân viên xử lý việc.
- Hiển thị trong admin `/internal-wiki` như một phần của sổ tay nội bộ.
- Seed mẫu cho housekeeping, airport transfer, maintenance.
- Internal RAG đã được tách riêng với Playbook.

### 5.9 Internal RAG và Wiki nội bộ

- Internal RAG dùng collection Qdrant riêng, tách khỏi Guest RAG.
- `/internal-knowledge`: quản trị tài liệu nội bộ, upload text/file, xem/sửa/xóa chunks.
- Metadata scope hỗ trợ all/specific cho khách sạn và bộ phận.
- `/internal-wiki`: view sổ tay cho admin, gom Playbook và tài liệu Internal RAG.
- Wiki admin có filter theo khách sạn, bộ phận, dịch vụ, ngôn ngữ, nhóm tài liệu.
- Wiki admin có phân trang riêng cho Playbook và tài liệu.
- `/wiki-quality`: kiểm tra Internal RAG issues và service thiếu bộ phận/playbook/SLA.
- Staff app có màn `Sổ tay` riêng để tra cứu Internal RAG dùng chung, không chen vào màn xử lý việc.
- Staff app có Internal Q&A assistant: LLM tóm tắt câu trả lời từ Internal RAG và hiển thị nguồn tham chiếu.

### 5.10 Guest lifecycle, conversations, survey

- Gom conversations theo lifecycle/chu trình phục vụ.
- Định nghĩa đóng lifecycle theo timeout hoặc thao tác kết thúc có xác nhận.
- Survey khéo léo sau khi close lifecycle.
- `/conversations` hiển thị theo lifecycle, có thông tin survey.
- Conversation meta lưu `senderType`, `botMode`, `llmModel`, `handoffRequired`, `draftStatus` để biết lúc nào AI trả lời, AI tạo nháp, staff trả lời hoặc system mở luồng.
- Hotel settings có cấu hình cảnh báo survey thấp, mặc định điểm thấp hơn `4/5`.
- Khi tablet gửi survey thấp, backend tạo notification `survey.low_score` cho staff theo bộ phận cấu hình.
- Guest inbox tổng hợp hoạt động theo thiết bị/tablet guest.
- Guest journeys là trang riêng theo dõi hành trình khách.

### 5.11 Notification workflow

- Có bảng notifications, notification deliveries, notification rules.
- Notification inbox trong admin/staff.
- Notification rules theo event/status/department/user.
- Có default rule fallback.
- Có notification `survey.low_score` khi khách đánh giá thấp hơn ngưỡng cấu hình.
- Có seed notification rules mẫu.
- Có header notification trong admin.
- Có profile user với kênh thông báo cá nhân: Telegram, Zalo, Facebook, preferred channel, bật/tắt notification. Hạn chế: các kênh này mới được **lưu**, chưa được dùng để gửi. Hiện chỉ có kênh trong app và Telegram cấp khách sạn cho yêu cầu dịch vụ mới.
- Hạn chế khác ([notifications-hitl-review-plan.md](notifications-hitl-review-plan.md)):
  - trạng thái đã đọc dùng chung cho cả bộ phận;
  - cron escalation chỉ xét 100 việc cũ nhất và chạy trùng khi có nhiều instance.

### 5.11 User, RBAC, Platform admin

- Có hệ thống user/JWT.
- User có username/email/phone/displayName/password.
- User có profile mở rộng.
- User có quyền platform và membership theo từng khách sạn.
- Role/permission catalog.
- Permission gắn theo resource, có mini app permission như `miniapp:food_order:*`.
- Department catalog gốc.
- Hotel membership có roles, permissions, department keys.
- Admin không được cấp quyền vượt quá quyền mình có theo nguyên tắc thiết kế.
- API nghiệp vụ đang dần được siết bằng permission guard.
- Hạn chế nghiêm trọng ([rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md)):
  - quyền hiện **gộp phẳng qua mọi membership**, chưa tính theo từng khách sạn;
  - route theo `:id` (api-key, webhook, tài liệu RAG, scenario) chưa đối chiếu khách sạn;
  - hotel admin sửa được catalog toàn platform;
  - API key lưu plaintext;
  - `tokenVersion` chưa được kiểm tra.

### 5.12 Staff app và availability

- Staff app riêng, nhẹ hơn admin.
- Nhân viên xem việc theo bộ phận.
- Nhận việc service, food-order, laundry-order, transport-request, maintenance-ticket và Lost & Found case; đổi trạng thái và thêm note.
- Service submission và laundry order có quick-report bằng text/voice trong Staff App; backend rule/LLM parse thành action an toàn, validate rồi mới cập nhật status/timeline.
- Xem quá hạn/sắp hạn.
- Xem lịch sử việc của tôi.
- Cập nhật profile cá nhân.
- Tab `Chat khách` cho staff có quyền `conversation:assist` xem các session live đang handoff/staff chat hoặc toàn bộ tablet chat live, đọc hội thoại, gửi reply trực tiếp, đổi mode bot theo session và duyệt/sửa/bỏ AI draft.
- Có app mobile Expo riêng cho thao tác nhanh: login, inbox, filter SLA/của tôi/đã xong và nhận việc nhanh.
- Staff mobile có chấm công GPS: vào ca/ra ca, kiểm tra bán kính khách sạn, bắt ảnh check-in/check-out theo setting và đồng bộ availability/offwork.
- Staff mobile có tab lịch sử chấm công; ảnh chấm công lưu Cloudinary qua `CLOUDINARY_TIMEKEEPING_FOLDER=timekeeping_images`.
- Cập nhật availability:
  - đang nhận việc
  - đang rỗi
  - bận
  - sắp nghỉ
  - offwork
  - sắp on
- Permission tách riêng cho availability/handover:
  - `staff_availability:read`
  - `staff_availability:update_self`
  - `staff_availability:manage`
  - `staff_handover:request`
  - `staff_handover:approve`
- Giai đoạn hiện tại: Staff bấm `Offwork` phải nhập lý do, hệ thống tạo request chờ duyệt và gửi notification cho quản lý; Staff có thể hủy khi còn pending; `/supervisor` và Staff app có quyền duyệt đều xem được request pending.
- Quản lý có thể xem/giao việc linh hoạt hơn dựa trên trạng thái nhân viên.

### 5.13 Restaurant/Food-order mini app

Đã xây dựng mini app đặt món khá đầy đủ:

- CRUD danh mục, món, menu, combo, bàn.
- Món có ảnh/video/detail/giá/tag/bestseller/recommended.
- Size/topping/options cấu hình thân thiện.
- Menu theo ngày/giờ.
- Menu hỏi từ bot trả theo buổi/ngày, ưu tiên Restaurant API thay vì RAG.
- Combo linh hoạt từ tập hợp món lẻ.
- Cảnh báo combo nếu món con hết hàng.
- QR bàn có URL tránh trùng theo hotel/table.
- Order theo QR bàn/tablet/online.
- Dining session/bill gom nhiều order.
- Thanh toán tách khỏi trạng thái phục vụ.
- Trạng thái cuối là completed, không phải paid.
- VietQR là lựa chọn bật/tắt theo hotel settings; khi khách mở QR sẽ tạo `payment_transactions.pending`.
- Webhook hoặc batch reconcile từ SePay/Casso/generic match theo mã bill và số tiền; secret bắt buộc, gửi qua header.
- Production webhook dùng chung backend handler nhưng URL phải tách theo khách sạn và nghiệp vụ, ví dụ `/v1/vietqr/restaurant/webhook/:hotelId` và `/v1/vietqr/laundry/webhook/:hotelId`.
- Nếu số tiền khớp, backend tự tạo `dining_payment` method `qr` và cập nhật trạng thái thanh toán.
- Nếu khách chuyển thiếu/thừa, transaction chuyển `amount_mismatch` để admin xác nhận tay.
- Nếu chưa có nguồn đối soát tự động, admin vẫn ghi nhận thanh toán manual như cũ.
- In bill theo bill/session thay vì từng order lẻ.
- Admin có Orders/Bếp/Bar/Bills/Reports.
- Tablet/food-order xem trạng thái order và món đã đặt.
- Bestseller filter và báo cáo món bán chạy.
- Gợi ý mở food-order khi bot trả menu.
- Food-order đã theo Mini App Protocol như laundry/transport/maintenance: nhận runtime context, dùng mini-app session token nếu có và bắn event submit/cancel/error về tablet.

Hạn chế đã biết (review 2026-12-18, chi tiết: [restaurant-vietqr-review-plan.md](restaurant-vietqr-review-plan.md)):
- Đợt sửa 1 (nhánh `fix/restaurant-vietqr-batch1`, chưa merge) đã vá: webhook VietQR bắt buộc secret qua header và nhận đúng payload SePay/Casso; chống ghi trùng thanh toán; khách không tự chọn phòng/bàn/bill và không xem được bill người khác; tablet không gắn API key lên URL; validate order; menu/promotion theo múi giờ khách sạn.
- Đã có (2026-12-22, nhánh `fix/restaurant-vietqr-batch1`): tra soát tiền vào, phí phục vụ/VAT, hoàn tiền, báo cáo từ dòng thanh toán, QR VietQR tự vẽ, QR bàn ký số không chứa key với phiên bàn T2.
- Còn lại: key phòng thấy bill của khách trước và "tính vào phòng" chưa tạo công nợ (chờ `stayId`); chưa cảnh báo bàn mở quá lâu; QR bàn cũ có key cần in lại.

### 5.14 Maintenance mini app

Maintenance khác service form thường vì đây là luồng incident/work-order:

- Có bảng riêng `maintenance_categories`, `maintenance_tickets`, `maintenance_ticket_events`.
- Status workflow riêng theo work order: phân loại, kiểm tra, duyệt chi phí/vật tư, sửa chữa, chờ vật tư/nhà cung cấp, nghiệm thu và hoàn tất.
- Có severity: `low`, `medium`, `high`, `urgent`; severity quyết định SLA mặc định, deadline phản hồi/hoàn thành và priority notification.
- Ticket có `responseDueAt`, `completionDueAt`, `respondedAt`; hotel settings có `maintenance.slaBySeverity` để chỉnh SLA theo từng mức độ.
- Cron notification tạo cảnh báo `maintenance.response.overdue` và `maintenance.completion.overdue`, đồng thời ghi event timeline để tránh gửi trùng liên tục.
- Có location context: phòng, khu vực chung, nhà hàng, back-of-house hoặc khác.
- Ảnh/video sự cố upload qua Cloudinary với folder riêng `CLOUDINARY_MAINTENANCE_FOLDER`.
- Timeline event lưu được `stage`, note, attachments, materials, labor items, cost, approval và checklist để biến maintenance thành phiếu sửa chữa có chứng từ.
- Worklog có vật tư/công tự sinh `expense_records`; chi phí vượt ngưỡng tạo phiếu chờ duyệt ở `/expense-approvals`.
- Ngưỡng duyệt chi phí cấu hình theo từng khách sạn trong `hotel.settings.expenseApprovalPolicy`.
- Approval chi phí maintenance pending tạo notification `maintenance.expense.approval_required`, fallback tới kế toán/cấp khách sạn nếu chưa có rule riêng.
- Có tùy chọn sync Google Sheets theo từng khách sạn qua `hotel.settings.maintenance.googleSheets`; backend append snapshot ticket và timeline worklog để staff theo dõi ngoài hệ thống.
- Tablet activity feed hiển thị ticket bảo trì và cho khách hủy khi còn `submitted`.
- Staff Inbox/Staff app là workbench xử lý maintenance nội bộ: nhận việc, xem deadline, ảnh lỗi, ghi worklog, vật tư/công, báo cần duyệt chi phí và lọc việc của tôi/quá hạn/sắp hạn/lịch sử.
- Supervisor workload và Operations Reports tính cả `miniapp:maintenance`.
- Backend đã có nền Maintenance Knowledge Capture: tạo draft case từ ticket đã verified/completed, CRUD case, duyệt/publish log và SQL `docs/maintenance-knowledge-capture.sql`.
- Catalog mặc định trỏ `http://localhost:5177` và quyền theo namespace `miniapp:maintenance:*`.

### 5.14.1 Lost & Found mini app

Lost & Found được thiết kế theo case dài hạn và task ngắn hạn:

- Backend có module riêng `@app/lost-found` với bảng `lost_found_cases`, `lost_found_tasks`, `lost_found_events`, `lost_found_storage_locations`.
- Case lưu hồ sơ khách báo mất hoặc đồ tìm thấy, mô tả, vị trí, thông tin liên hệ, ảnh/chứng từ, trạng thái trả đồ và metadata tablet/session.
- Task là việc ngắn hạn như kiểm tra phòng, hỏi housekeeping, gọi lại khách hoặc hẹn trả; workload nên tính theo task/case đang nóng, không ép case dài hạn luôn treo cho nhân viên.
- Admin `/lost-found` quản lý case, filter, tạo case nhanh, đổi trạng thái, tạo task và xem timeline.
- Admin `/lost-found` quản lý thêm kho/kệ Lost & Found, lưu kho/xuất kho từng case và ghi timeline lưu trữ độc lập với workflow chính.
- Staff app hiển thị Lost & Found trong inbox theo permission/department, cho nhân viên nhận case mới và đổi trạng thái theo Status Catalog `lost_found_case`.
- Mini app `hospitality-lost-found` cho khách báo mất/nhặt được đồ, upload ảnh/video, xem lịch sử và hủy hồ sơ giai đoạn sớm.
- Tablet mở Lost & Found từ khu “Dịch vụ”, nhận context/token theo Mini App Protocol và refresh activity feed qua `postMessage`.
- Tablet hiển thị Lost & Found trong “Yêu cầu của bạn”, có label trạng thái, preview ảnh/video và nút hủy khi còn được phép.
- Catalog mặc định dùng app key `lost_found`, status domain `lost_found_case`, trigger như `mất đồ`, `thất lạc`, `lost item`, `found item`.
- Hướng mở rộng tiếp là matching tự động giữa lost report và found item, upload ảnh theo từng task, cảnh báo quá hạn lưu kho/retention.

### 5.15 Mini-app catalog

- Có catalog gốc cho mini app.
- Catalog mặc định hiện có `food_order`, `laundry`, `transport`, `maintenance` và `lost_found`.
- Mini app có app key, route/base URL, permissions, metadata, SLA/notification/inbox config.
- Mini app có `triggerKeywords` để bot gợi ý mở app từ chat tablet và `routingPriority` để xử lý khi trùng trigger với service/scenario.
- Có protocol field cho cách nhúng/mở app: `launchMode`, `allowedOrigins`, `requiredScopes`, `contextSchema`, `eventSchema`.
- Mini App Protocol chuẩn hóa launch context, mini-app session token, postMessage event, activity feed contract, status workflow và permission namespace.
- `docs/mini-app-catalog.md` đã có Spec chuẩn hóa catalog v2 cho app mới: identity, launch, trigger/routing, context, permission, workflow, assignment, activity/inbox/report mapping, SLA/notification, payment và UI metadata.
- Backend entity/seed `MiniAppCatalog` đã bổ sung field v2; môi trường không dùng synchronize có SQL `docs/mini-app-catalog-v2.sql`.
- Platform Admin `/mini-apps` đã có form cấu hình Mini App Catalog v2 bằng dropdown, checkbox, list và key/value repeater, không bắt admin nhập JSON thô cho các phần phổ biến.
- Tablet có endpoint `/v1/hotel/mini-apps` để lấy mini app được phép mở theo API key hiện tại.
- Tablet có fallback URL dev cho `lost_found` để DB/catalog cũ vẫn hiện nút mở app; production nên cập nhật Mini App Catalog và API key scopes đầy đủ.
- Tablet có endpoint `/v1/hotel/mini-apps/:appKey/session-token` để cấp JWT ngắn hạn cho mini app.
- Tablet có listener `postMessage` để mini app báo submit/cancel/payment/status rồi refresh activity feed hoặc đóng modal.
- Bot có thể trả CTA `miniapp://appKey`; tablet tự resolve URL từ Mini App Catalog.
- Nếu khách trả lời ngắn như `mở`/`open` khi CTA mini-app đang chờ, tablet mở mini-app ngay thay vì gửi tiếp qua LLM.
- Food-order, laundry, transport, maintenance và Lost & Found là các mini app hiện tại đã chạy theo protocol: ưu tiên URL từ catalog, nhận context/token từ host và gửi event về tablet bằng `postMessage`.
- Tablet, Staff app và các màn admin tổng quan/report đọc nhãn, status domain, route/admin path từ Mini App Catalog; `food_order` không còn phụ thuộc env URL riêng trong tablet.
- Gateway có Mini App Adapter Contract để map dữ liệu riêng của từng app sang activity feed, staff inbox và operations report.
- Adapter hiện có cho `food_order`, `laundry`, `transport`, `maintenance` và `lost_found`; app mới chỉ cần thêm adapter thay vì sửa rải rác từng màn hình.
- Admin có thể xem/apply mini app theo khách sạn.
- Food-order được xem như mini app, không hardcode thành “order” chung chung nữa.

### 5.15 Webhooks

- Webhooks dùng để hệ thống gửi dữ liệu ra ngoài khi có event như conversation/service/order.
- Khi chưa cấu hình webhook, hệ thống nội bộ vẫn xử lý bình thường.
- Webhook là outbound integration, không phải luồng xử lý nội bộ chính.

### 5.16 Tablet signage

- Backend có module `@app/signage` và bảng `signage_content`.
- Admin `/signage` quản lý media, thời lượng, thứ tự, lịch áp dụng, bật/tắt và CTA.
- Media upload qua Cloudinary với `CLOUDINARY_SIGNAGE_FOLDER`.
- Tablet lấy playlist qua `GET /v1/hotel/signage` bằng API key hiện tại.
- Signage hỗ trợ phạm vi `all`, theo tablet/API key hoặc theo phòng; nội dung cá nhân được ưu tiên trước nội dung chung.
- Tablet idle timer reset theo touch/keyboard/voice/TTS/modal/mini-app `postMessage`.
- Signage CTA mở được URL, service form hoặc mini-app theo catalog hiện có.
- Analytics log `signage_shown`, `signage_dismissed`, `signage_cta_clicked`.
- Admin `/signage` có báo cáo lượt hiển thị, lượt thoát, CTA, CTR, hiệu quả theo nội dung, theo tablet/phòng và event gần đây.
- Đã có spec `docs/signage-analytics.md` cho báo cáo hiệu quả signage theo nội dung, tablet/phòng, CTA và conversion sang service/mini-app.
- Scenario type đã dự phòng `idle_timeout`, nhưng giai đoạn hiện tại signage chạy bằng module riêng để không làm lệch luồng chat.

## 6. Luồng xử lý tiêu biểu

### 6.1 Khách hỏi bằng voice/chat

```txt
Khách nói/chat
→ Tablet gửi text/audio
→ STT nếu là voice
→ LLM normalize/correct STT
→ Orchestrator phân tích intent/ngôn ngữ/context
→ Kiểm tra botOperationMode
→ Ưu tiên live API / restaurant / service / scenario / RAG
→ LLM sinh câu trả lời cuối nếu cần
→ Tablet hiển thị text + TTS đọc
→ Lưu conversation/lifecycle
```

### 6.2 Khách gọi dịch vụ

```txt
Khách hỏi đúng trigger service
→ Bot mở form dịch vụ
→ Khách submit form
→ Backend tạo service_submission
→ Notification tới bộ phận/user theo rule
→ Staff nhận việc hoặc được gán
→ Staff đổi trạng thái/thêm note
→ SLA/audit/report cập nhật
→ Tablet hiển thị trạng thái yêu cầu cho khách
```

### 6.3 Staff xử lý service

```txt
Staff app đăng nhập JWT
→ Xem inbox theo hotel/department
→ Nhận việc hoặc xử lý việc được gán
→ Nếu chưa có assignedUserId, backend auto-claim staff là current handler
→ Staff xem playbook nếu có
→ Đổi trạng thái/note thủ công hoặc dùng quick-report text/voice
→ Audit timeline lưu actor/status/note
→ Report tính theo người xử lý hiện tại
```

### 6.4 Khách đặt món

```txt
Khách mở food-order từ QR/tablet/bot CTA
→ Chọn menu/món/combo/options
→ Gửi order
→ Backend tự áp promotion auto-apply tốt nhất nếu đủ điều kiện
→ Backend tạo dining session/bill/order
→ Bếp/bar/admin thấy order
→ Cập nhật trạng thái phục vụ từng order
→ Thanh toán theo bill/session
→ Nếu dùng VietQR: tạo pending transaction, đối soát webhook/batch, xử lý lệch tiền hoặc fallback manual
→ In bill và báo cáo doanh thu/món bán chạy
```

### 6.5 Khách đặt giặt là

```txt
Khách mở laundry từ tablet/bot CTA
→ Chọn loại đồ, loại giặt và số lượng
→ Gửi order laundry
→ Staff/admin nhận order và đổi trạng thái xử lý
→ Khách theo dõi lịch sử order trên tablet/mini-app
→ Nếu dùng VietQR: tạo pending transaction theo mã LD-..., webhook/batch đối soát hoặc admin xác nhận tay
→ Admin xem Bills/Báo cáo giặt là
```

### 6.6 Khách đặt xe/đưa đón

```txt
Khách mở transport từ tablet/bot CTA
→ Điền loại chuyến, điểm đón/trả, giờ, chuyến bay nếu có và thông tin liên hệ
→ Backend tạo transport_request
→ Admin/concierge kiểm tra, gọi nhà xe, báo giá và cập nhật trạng thái
→ Khách theo dõi trong Yêu cầu của bạn trên tablet và tab Lịch sử trong mini app
→ Admin xem báo cáo yêu cầu, báo giá và thanh toán
```

## 7. Dữ liệu và quyền định danh

### 7.1 API key

API key vẫn dùng cho thiết bị và kênh không đăng nhập:

- Tablet guest.
- QR/mini app context.
- Staff device hoặc integration nếu cần.

API key giúp biết yêu cầu phát sinh từ tablet/bàn/thiết bị nào.

### 7.2 JWT user

JWT user dùng cho người nội bộ:

- Admin khách sạn.
- Platform admin.
- Staff app.
- Audit actor.
- Permission guard.
- Notification cá nhân.
- Assignment/current handler.

### 7.3 Hotel membership

Một user có thể thuộc nhiều khách sạn. Mỗi membership có thể có:

- Role keys.
- Permissions.
- Department keys.
- Active/disabled.

Lưu ý: department được giữ theo từng khách sạn, nhưng permissions hiện bị gộp thành một danh sách chung khi build token. Xem RBAC plan A1.

## 8. Những nguyên tắc kiến trúc đã thống nhất

- Tablet/guest không cần login, định danh bằng API key.
- User/JWT dành cho nội bộ và staff.
- Platform admin quản lý catalog/tenant/user gốc.
- Hotel admin quản lý cấu hình trong phạm vi khách sạn.
- Staff app tối giản, ưu tiên thao tác nhanh.
- RAG guest và Internal RAG đã tách riêng collection và UI.
- Playbook là hướng dẫn có cấu trúc, không phải RAG.
- Wiki nội bộ là lớp hiển thị tổng hợp từ Playbook và Internal RAG, chưa tạo DB wiki riêng.
- Mini app là module mở rộng có catalog và permission riêng.
- Mini app nên cắm qua iframe/micro-frontend theo Mini App Protocol và khai báo Mini App Catalog v2 thay vì nối riêng từng app.
- Mini App Catalog là nguồn chung cho app key, URL/route, permission, trigger, launch context, status workflow và UI metadata.
- Tablet, Staff app và Admin chỉ nên đọc nhãn/route/quyền/trạng thái mini-app từ catalog; không hardcode riêng `food_order`, `laundry`, `transport`, `maintenance` hoặc `lost_found` nếu catalog đã có.
- Mini App Adapter Contract là lớp map dữ liệu riêng của từng app sang activity feed, staff inbox và operations report.
- Bot Admin/Insight Bot chỉ đọc dataset report do backend chuẩn bị, không tự query database trực tiếp; các nhận định thiếu dữ liệu phải ghi rõ là proxy hoặc giả thuyết cần kiểm chứng.
- Khi thêm mini-app mới, cần đăng ký catalog và adapter activity/inbox/report; logic nghiệp vụ riêng vẫn nằm trong module/lib riêng của app đó.
- Với nghiệp vụ dài hạn như Lost & Found, workload nên tính bằng task ngắn hạn thay vì ép case dài hạn luôn là việc đang treo.
- PMS bên ngoài nên tích hợp qua module/connector riêng, là nguồn bổ sung guest stay/booking/room context chứ không làm tablet/service/mini-app phụ thuộc cứng.
- PMS context nếu có sẽ enrich bot, auto-fill form và post charge; nếu PMS lỗi hoặc chưa cấu hình thì hệ thống fallback về API key/tablet/session như hiện tại.
- Human-in-the-loop không tạo lifecycle riêng; staff/AI/system message phải nằm chung conversation để audit và survey không bị đứt đoạn.
- Bot mode ưu tiên theo thứ tự session override → API key/tablet context → hotel settings để staff có thể can thiệp một phiên khách mà không ảnh hưởng toàn khách sạn.
- Staff chỉ được can thiệp conversation khi lifecycle còn `active`, `idle` hoặc `reopened`; `idle` vẫn là live vì khách có thể chưa chat tiếp, còn conversation đã closed/end chỉ dùng để xem/audit ở admin.
- Tablet và Staff ưu tiên nhận conversation realtime bằng WebSocket namespace `/conversation-realtime`; nếu socket lỗi sẽ fallback về SSE qua `ConversationRealtimeService`.
- Khi có `REDIS_URL`, backend dùng Redis pub/sub backplane để chạy nhiều instance, còn thiếu Redis thì fallback in-memory.
- Khi phát sinh `handoffRequired=true`, backend tạo notification `conversation.handoff_required` cho staff theo rule, fallback về `frontdesk`.
- Frontend mới nên dùng `@hospitality/ui` từ `packages/ui` theo hướng shadcn-style, không copy primitive UI riêng từng app.
- Riêng mobile React Native dùng primitive riêng và NativeWind; không import trực tiếp `packages/ui` web.
- Dữ liệu thực tế từ mini app/live API/service nên ưu tiên hơn RAG khi cùng domain.
- Thanh toán food-order/laundry tách service status, payment status và payment transaction để xử lý VietQR/đối soát/manual fallback.
- VietQR không dùng chung một webhook URL cho mọi khách sạn; mỗi khách sạn/nghiệp vụ nên có endpoint riêng để dùng đúng tài khoản nhận tiền, `descriptionPrefix`, secret và trạng thái bật/tắt.
- Chi phí phát sinh được lưu thành sổ chi phí riêng; duyệt chi phí là workflow riêng, không ghi đè note nghiệp vụ.
- Audit timeline giữ lịch sử, còn `assignedUserId` là người xử lý hiện tại/cuối cùng.
- Test bot nên chạy qua Bot Quality dry-run để không tạo conversation/lifecycle/service/order giả.

## 9. Tài liệu liên quan

Kết quả review code và kế hoạch sửa (2026-12-18):

- `docs/review-summary-and-decisions.md`: tổng hợp, thứ tự sửa, câu hỏi cần chốt
- `docs/stt-tts-review-plan.md`
- `docs/llm-orchestrator-review-plan.md`
- `docs/rag-review-plan.md`
- `docs/scenario-review-plan.md`
- `docs/live-apis-review-plan.md`
- `docs/session-analytics-review-plan.md`
- `docs/notifications-hitl-review-plan.md`
- `docs/rbac-identity-auth-review-plan.md`
- `docs/hotel-service-registry-review-plan.md`
- `docs/restaurant-vietqr-review-plan.md`

Một số docs chi tiết đang có:

- `docs/service-registry-spec.md`
- `docs/service-playbook.md`
- `docs/food-order-module.md`
- `docs/vietqr-payment.md`
- `docs/expense-approvals.md`
- `docs/expense-approvals.sql`
- `docs/payment-transactions.sql`
- `docs/mini-app-catalog.md`
- `docs/mini-app-adapter-contract.md`
- `docs/mini-app-protocol.md`
- `docs/identity-rbac-abac.md`
- `docs/staff-inbox.md`
- `docs/staff-mobile-app.md`
- `docs/staff-attendance.md`
- `docs/staff-attendance.sql`
- `docs/staff-quick-report.md`
- `docs/internal-rag.md`
- `docs/staff-availability.md`
- `docs/operations-reports.md`
- `docs/admin-insight-bot.md`
- `docs/pms-integration.md`
- `docs/maintenance-knowledge-capture.md`
- `docs/maintenance-knowledge-capture.sql`
- `docs/lost-found-app.md`
- `docs/lost-found-storage.sql`
- `docs/supervisor-and-wiki-quality.md`
- `docs/guest-inbox.md`
- `docs/guest-journey.md`
- `docs/human-in-the-loop.md`
- `docs/human-in-the-loop-websocket.md`
- `docs/live-apis.md`
- `docs/scenario-flow.md`
- `docs/signage.md`
- `docs/signage-analytics.md`
- `docs/signage.sql`
- `docs/scenario-versions.sql`
- `docs/stt-offline.md`
- `docs/stt-provider-selection.md`
- `docs/tts-language.md`
- `docs/tts-multilingual-voices.md`
- `docs/api-key-actors-and-scopes.md`
- `docs/service-notifications-telegram.md`
- `docs/lifecycle-survey.md`
- `docs/notification-rules-and-service-assignment.md`
- `docs/bot-quality-test-sets.md`
- `docs/bot-quality-test-cases.sql`

## 10. Hướng phát triển tiếp theo

**Ưu tiên hiện tại:** chưa làm tính năng mới. Sửa theo kết quả review, bắt đầu bằng Giai đoạn 0 bảo mật chung, rồi tới đúng cho tiếng Việt và English (xem [review-summary-and-decisions.md](review-summary-and-decisions.md)). Các hướng dưới đây làm sau đợt sửa.

Các hướng có giá trị cao tiếp theo:

- Chuẩn hóa internal wiki sâu hơn nếu cần thêm quyền/nhóm tài liệu riêng.
- Smart routing/gợi ý người xử lý tốt nhất theo workload và availability.
- Guest recovery case khi survey thấp, service quá hạn hoặc khách hủy.
- Staff handover/offwork nâng cao hơn theo ca thực tế.
- Notification escalation nâng cao theo rule, ca làm, availability.
- Từ conversation/survey/RAG issue chỉ nên có nút tạo/import test case vào Bot Quality; không tạo runner dry-run riêng để tránh chồng chéo.
- PMS integration: connector tới app đặt phòng/PMS ngoài để lấy guest stay, room context, auto-fill form và post charge về phòng khi PMS hỗ trợ.
- Làm gì: Cấu trúc nội dung công khai (RAG documents, FAQ khách sạn) theo schema.org/FAQ để các AI ngoài (ChatGPT, Gemini) trích dẫn đúng khi khách tìm hiểu trước khi đặt phòng.
- Công nghệ: Module xuất nội dung RAG hiện có sang định dạng structured data (JSON-LD) trong admin `/knowledge`.

- Nâng cấp signage thành campaign nâng cao: A/B testing CTA, báo cáo chuyển đổi và trigger `idle_timeout` chạy qua Scenario Engine khi cần nội dung động hơn.
