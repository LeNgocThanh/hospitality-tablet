# Feature Map

File này giúp tránh phát triển chồng chéo. Nếu một domain đã có nguồn dữ liệu sống hoặc module riêng, không nên tạo thêm RAG/scenario/service song song trừ khi có fallback rõ ràng.

> **Review code 2026-12-18:** mục "Đã có" là tính năng đã có code, không có nghĩa đã chạy đúng hoàn toàn. Lỗi và kế hoạch sửa xem [review-summary-and-decisions.md](review-summary-and-decisions.md). Giai đoạn hiện tại ưu tiên sửa cái đang có, chưa làm mục "Nên làm tiếp".

## Đã có

- **Tablet voice/chat**: text chat, voice input, STT, normalize transcript, TTS, stop voice, đổi ngôn ngữ, quay lại màn hình đầu.
- **Đa ngôn ngữ**: UI tablet, quick questions, quick services, service labels/form labels, food-order UI/menu/item/options có fallback ngôn ngữ.
- **Live APIs**: time/date, weather theo lat/lng có fallback, FX, hotel config, priority, no-data message. Chuyển sang rule kế tiếp khi lỗi chưa chạy đúng (live-apis plan).
- **RAG knowledge**: upload, list/filter/paging, clone sang nhiều hotel, view/edit/delete chunks, health check, test query, cải thiện từ conversations/survey.
- **Routing Test Center**: cảnh báo trigger sai và test route dự kiến.
- **Bot Quality Test Sets**: `/bot-quality` lưu test case theo hotel, chạy dry-run từng câu bằng Next/Stop/Auto run concurrency 1, không ghi conversation thật.
- **Scenario engine**: keyword, LLM intent, RAG category, always trigger, action chain, CTA URL/video/service form, versioning/rollback, webhook registry.
- **Catalog gốc**: service/status/department/mini-app catalog quản lý ở Platform App; Hospitality Admin chỉ áp dụng/cấu hình theo khách sạn khi cần. Lưu ý: backend hiện vẫn mở CRUD catalog ở `/v1/admin/*-catalogs` cho quyền `catalog:manage`, mà `hotel_admin` có quyền này (RBAC plan B4).
- **Hotel Departments**: mỗi khách sạn có danh sách bộ phận riêng; API key và service registry chọn từ DB.
- **Service Registry**: dịch vụ theo hotel, form động, triggers nhiều cụm từ, SLA, submit, tracking theo API key/session.
- **Service Submissions**: inbox đăng ký dịch vụ, filter theo hotel/service/status từ DB, bảng động theo payload.
- **Service Audit**: timeline đổi trạng thái theo submission, note/actor/status transition.
- **Supervisor View**: quản lý nhìn nhanh việc nóng, chưa nhận, quá ngưỡng, workload, việc từng nhân viên đang nhận và availability.
- **Guest Activity Feed**: tablet xem service, food-order, laundry, transport, maintenance và Lost & Found của mình, tách tab đang thực hiện/đã kết thúc.
- **Guest Inbox**: admin xem guest theo thiết bị/API key, có timeline conversation/service/mini-app, filter thời gian, phân trang, SLA mini-app từ catalog.
- **Staff Inbox/App**: staff app riêng và admin view theo department/user login, xử lý service/food-order/laundry/transport/maintenance/Lost & Found, nhận việc mini-app, notification, profile và availability.
- **Internal Wiki/Wiki Quality**: wiki nội bộ từ Internal RAG + Playbook, dashboard kiểm tra lỗi tri thức và service thiếu playbook/SLA/bộ phận.
- **Restaurant/Food Order**: danh mục/món/combo/options/menu theo giờ/bàn QR/order/dining session/payment/bếp-bar/report/bestseller.
- **Laundry Mini App**: catalog nhóm đồ/loại đồ, bảng giá theo loại giặt, mini-app khách gửi order giặt là, UI tối ưu iframe tablet với giỏ hàng sticky, admin có Orders/Bills/Báo cáo.
- **Transport Mini App**: khách đặt xe/đưa đón/thuê xe, staff báo giá/điều phối nhà xe, workflow quote và thanh toán.
- **Maintenance Mini App**: khách báo lỗi có ảnh/video, staff kỹ thuật xử lý worklog, chi phí, nghiệm thu và knowledge capture.
- **Lost & Found Mini App**: khách báo mất/nhặt được đồ, upload ảnh/video, xem lịch sử, hủy case sớm; staff/admin xử lý case dài hạn và task ngắn hạn.
- **Mini App Catalog**: khai báo app nhỏ như `food_order`, `laundry`, `transport`, `maintenance`, `lost_found`, gồm URL/route, trigger keywords, routing priority, CTA mở app bằng nút hoặc reply `mở`, status domain, workflow, department, SLA, notification, inbox mapping; CRUD nằm ở Platform App.
- **API key actors/scopes**: tablet, staff_device, integration, readonly; scope chọn từ UI (backend chưa validate theo danh mục).
- **Telegram notification**: gửi thông báo cấp khách sạn khi có service submission mới.
- **Notification trong app**: rule engine, inbox, SLA escalation cron.
- **Human-in-the-loop**: bot mode theo hotel và theo session, AI draft cần duyệt, staff chat, realtime WebSocket/SSE.
- **Lifecycle & survey**: gom conversations theo phiên, survey sau close, admin xem theo lifecycle.

## Dễ chồng chéo

- **Service form vs scenario**: nếu mục tiêu là nhận thông tin khách qua form, ưu tiên Service Registry; scenario chỉ nên dẫn CTA hoặc bổ sung nội dung hội thoại.
- **Service Registry vs mini-app**: dịch vụ đơn giản dùng form động; nghiệp vụ nhiều màn hình/trạng thái như đặt món dùng mini-app.
- **Mini-app/live API vs RAG**: nếu domain có dữ liệu sống như restaurant menu, service status, food-order, weather, FX thì ưu tiên nguồn sống; RAG chỉ làm fallback có kiểm soát.
- **Mini-app trigger vs service/scenario**: mini-app dùng `routingPriority`; keyword càng cụ thể càng tốt để tránh mở nhầm app khi khách chỉ hỏi thông tin.
- **Routing Test Center vs Bot Quality**: Routing Test Center dùng để soi trigger/route; Bot Quality dùng để chạy câu trả lời dry-run và lưu kết quả kiểm tra chất lượng.
- **Scenario conflict rules**: Routing Test Center cảnh báo scenario trigger trùng service/live API để tránh kịch bản chen sai route.
- **Guest Activity UI**: không tạo drawer riêng cho từng mini-app; map về Guest Activity Feed.
- **Guest Inbox vs Staff Inbox vs Supervisor**: Guest Inbox nhìn theo thiết bị/khách; Staff Inbox để nhân viên xử lý việc; Supervisor để quản lý giám sát việc nóng/workload.
- **Status/service/department filter**: không hardcode UI nếu đã có catalog DB.
- **Payment vs order status**: payment là trạng thái riêng, không dùng `paid` làm trạng thái phục vụ cuối.

## Nên làm tiếp

- **Smart assignment**: gợi ý người nhận việc dựa trên workload, availability, department và lịch offwork.
- **Ops dashboard realtime sâu hơn**: thêm service/order đang chờ, thiết bị hoạt động, survey xấu, cảnh báo notification lỗi.
- **Bot Quality import nguồn lỗi**: conversation/survey/RAG issue chỉ làm nguồn tạo test case vào `/bot-quality`, không tạo runner dry-run riêng.
- **Mini-app adapter mới**: spa booking, tour booking. Adapter cho maintenance và transport đã có.
- **Billing/invoice sâu hơn**: theo phòng, theo ngày, export, tích hợp PMS/CRM.
- **Voice ordering nâng cao**: bot gom món/số lượng/options rồi mở food-order đúng context.

## Không nên làm thêm ngay

- Hardcode thêm department/service/status/mini-app ở frontend.
- Tạo RAG cho dữ liệu có API sống nếu chưa có rule ưu tiên/fallback.
- Tạo mini-app riêng cho nghiệp vụ chỉ cần form Service Registry.
