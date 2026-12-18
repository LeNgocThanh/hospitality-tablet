# Hospitality Voice Bot Docs

Thư mục này là tài liệu vận hành cho toàn bộ nền tảng hospitality: voice-bot, admin, platform admin, tablet, staff app và các mini-app.

## Nguồn tổng quan nên đọc trước

- `docs/system-overview.md`: bức tranh tổng thể mới nhất của toàn hệ thống.
- `docs/current-capabilities-and-roadmap.md`: năng lực hiện tại và hướng mở rộng theo ngôn ngữ vận hành.
- `docs/feature-map.md`: bản đồ tính năng để tránh làm chồng chéo.
- `docs/deployment-notes.md`: ghi chú chạy/deploy local/VPS.

## Review code và kế hoạch sửa (2026-12-18)

Đọc trước khi sửa code:

- `docs/review-summary-and-decisions.md`: tổng hợp kết quả review, lỗi xuyên suốt, Giai đoạn 0 bảo mật chung, lộ trình và **câu hỏi cần chốt**.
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

Doc mô tả tính năng có mục "Hạn chế đã biết" trỏ về plan tương ứng. Khi sửa xong một mục trong plan, cập nhật doc tính năng và xóa dòng hạn chế đó.

## Nhóm AI, bot và tri thức

- `docs/scenario-flow.md`: nguyên lý scenario, matcher, executor, versioning, webhook registry và conflict rules.
- `docs/live-apis.md`: cấu hình live API, ưu tiên, fallback và no-data message.
- `docs/routing-test-center.md`: test routing/trigger trước khi áp dụng.
- `docs/bot-quality-test-sets.md`: test set chất lượng bot bằng dry-run step-by-step.
- `docs/internal-rag.md`: Internal RAG cho nhân viên, tách khỏi Guest RAG.
- `docs/service-playbook.md`: playbook/sổ tay xử lý theo service.
- `docs/supervisor-and-wiki-quality.md`: Supervisor View và Wiki Quality Dashboard.

## Nhóm service và vận hành

- `docs/service-and-status-catalog.md`: service/status/department catalog gốc.
- `docs/service-registry-spec.md`: nguyên lý Service Registry và form động.
- `docs/service-registry-usage.md`: cách cấu hình service theo khách sạn.
- `docs/notification-rules-and-service-assignment.md`: notification rules, assignment và audit actor.
- `docs/service-notifications-telegram.md`: thông báo Telegram cấp khách sạn cho yêu cầu dịch vụ mới.
- `docs/human-in-the-loop.md`: bot mode, AI draft, staff chat với khách.
- `docs/human-in-the-loop-websocket.md`: realtime WebSocket/SSE cho hội thoại.
- `docs/operations-reports.md`: báo cáo vận hành theo service, mini-app, user, bộ phận và thời gian.
- `docs/staff-availability.md`: availability, offwork approval, handover và workload.
- `docs/staff-inbox.md`: staff app/inbox cho nhân viên xử lý service và mini-app.
- `docs/api-key-actors-and-scopes.md`: API key types/scopes cho tablet, staff device và integration.

## Nhóm guest/tablet

- `docs/guest-activity-feed.md`: activity feed chung cho service, food-order, laundry và mini-app tương lai.
- `docs/guest-inbox.md`: admin xem guest theo thiết bị/API key.
- `docs/guest-journey.md`: hành trình khách.
- `docs/lifecycle-survey.md`: lifecycle và survey.
- `docs/room-context.md`: room context từ API key.
- `docs/voice-message-flow.md`: voice message/STT flow.
- `docs/stt-offline.md`: STT offline và fallback cloud.
- `docs/stt-provider-selection.md`: lựa chọn STT provider.
- `docs/tts-language.md`: an toàn ngôn ngữ TTS.
- `docs/tts-multilingual-voices.md`: voice TTS đa ngôn ngữ.

## Nhóm mini-app và thanh toán

- `docs/mini-app-catalog.md`: Mini App Catalog, field cấu hình và cách áp dụng app.
- `docs/mini-app-catalog-v2.sql`: SQL bổ sung field v2 cho Mini App Catalog khi môi trường không dùng TypeORM synchronize.
- `docs/mini-app-protocol.md`: protocol chuẩn để mini-app nhận context, xác thực, postMessage, map activity và workflow.
- `docs/food-order-module.md`: restaurant/food-order, dining session, bill, payment, media và báo cáo.
- `docs/laundry-mini-app.md`: mini-app giặt là, catalog đồ, bảng giá, order/bill/report.
- `docs/transport-mini-app.md`: mini-app đặt xe/đưa đón theo mô hình concierge.
- `docs/maintenance-app.md`: mini-app/workflow bảo trì, báo lỗi, worklog, chi phí và nghiệm thu.
- `docs/vietqr-payment.md`: VietQR, payment transaction, webhook/batch reconcile và fallback manual.
- `docs/shared-ui-package.md`: quy ước dùng `packages/ui` chung cho frontend Vite.

## Nhóm identity/platform

- `docs/identity-rbac-abac.md`: user, JWT, role, permission, membership và guard.
- `docs/platform-admin-app.md`: platform admin quản lý tenant, user, role, permission và catalog gốc.

## SQL/migration ghi chú

Các file `.sql` trong `docs/` là ghi chú migration/dev seed từng giai đoạn. Chỉ chạy khi biết chắc môi trường cần migration đó.

## Docs đã bỏ vì out-of-date

- `docs/architecture.md`: đã được thay bằng `docs/system-overview.md`.
- `docs/food-order-app.md`: đã được gộp vào `docs/food-order-module.md`.
- `docs/service-registry-db-api.md`: endpoint/field cũ đã được thay bằng `docs/service-and-status-catalog.md`, `docs/service-registry-spec.md` và `docs/service-registry-usage.md`.

## Quy ước cập nhật docs

- Khi flow đã đổi, xóa mô tả cũ thay vì giữ song song.
- Không ghi “đã có” nếu tính năng mới chỉ là ý tưởng.
- Không hardcode service/status/department/mini-app trong docs nếu UI/API đã lấy từ DB/catalog.
- Ưu tiên ngôn ngữ vận hành dễ hiểu cho admin/khách sạn.
