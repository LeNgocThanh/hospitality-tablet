# Hospitality Platform — năng lực hiện tại và hướng mở rộng

Tài liệu này là bản mô tả hiện trạng theo ngôn ngữ vận hành. Khi một tính năng đã đổi flow, hãy cập nhật file này và xóa mô tả cũ để tránh phát triển chồng chéo.

> **Review code 2026-12-18:** nhiều mục dưới đây đã có nhưng còn lỗi quan trọng (định tuyến tiếng Việt, phân quyền theo khách sạn, secret trong settings, fallback live API…). Danh sách tổng hợp, thứ tự sửa và các câu hỏi cần chốt: [review-summary-and-decisions.md](review-summary-and-decisions.md). Thứ tự ưu tiên ngôn ngữ khi sửa: Việt, English → Trung, Nhật → Hàn, Pháp, Đức.

## 1. Trải nghiệm khách trên tablet

Khách có thể:

- Chat bằng text hoặc nói bằng mic.
- Chọn ngôn ngữ hiển thị ban đầu: Việt, Anh, Trung, Nhật, Hàn.
- Dùng câu hỏi nhanh, dịch vụ nhanh và mở lại màn hình đầu mà không dừng phiên.
- Dừng âm thanh TTS nếu câu trả lời dài.
- Mở URL/video/form dịch vụ/food-order từ câu trả lời hoặc quick services.
- Khi bot gợi ý mini-app bằng CTA, khách có thể bấm nút hoặc nhắn/nói `mở` để tablet mở app ngay.
- Xem `Yêu cầu của bạn`: service và mini-app activity đang thực hiện hoặc đã kết thúc gần đây.
- Hủy yêu cầu dịch vụ/mini-app khi trạng thái còn cho phép, kèm lý do.
- Mở mini-app giặt là để chọn loại đồ, loại giặt, số lượng và gửi order.

Tablet hiện tracking theo API key/session/tablet. Chưa bắt buộc khách đăng nhập.

## 2. Pipeline hiểu câu hỏi

Pipeline hiện có:

- STT offline, có cấu hình fallback cloud.
- Chuẩn hóa transcript sau STT để giảm lỗi câu nói không rõ.
- Nhận diện ngôn ngữ và cố gắng trả lời đúng ngôn ngữ khách dùng.
- Multi-intent có giới hạn để tránh ôm quá nhiều ý trong một câu.
- Memory summary/tags theo lifecycle/session.
- Routing qua service, scenario, live API, RAG, LLM.
- Routing test center để test trigger và cảnh báo cấu hình dễ match sai.

Hạn chế đã biết: xem [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md).
- Regex `\b` không khớp tiếng Việt có dấu.
- Không có mini-app ứng viên thì không xét service.
- Text chat chưa tự nhận diện ngôn ngữ.
- `routingPriorities.scenario` không đưa scenario lên trước live API.

Nguyên tắc routing:

- Mỗi khách sạn có `settings.routingPriorities` để chỉnh thứ tự ưu tiên giữa `mini_app`, `service`, `scenario`, `live_api`, `rag`.
- Không mở form dịch vụ chỉ vì match từ quá chung.
- Mini-app có thể có trigger riêng; keyword rõ như `đặt món` nên ưu tiên mở mini-app, keyword rộng như `menu` không nên dùng để tránh chặn Restaurant API/RAG.
- Nếu service không match rõ, fallback qua scenario/live API/RAG/LLM trước.
- Dữ liệu realtime hoặc nghiệp vụ sống như restaurant menu, thời tiết, tỷ giá, trạng thái service/order không nên lấy từ RAG nếu đã có nguồn live/API phù hợp.
- Time/date live API không trigger cho mọi câu có chữ `time`; ví dụ `check-in time` phải ưu tiên thông tin khách sạn/RAG/scenario.

Mặc định khuyến nghị: `mini_app = 1`, `service = 2`, `scenario = 3`, `live_api = 4`, `rag = 9`. Số nhỏ hơn thắng trước.

## 3. Live APIs

Live APIs dùng cho dữ liệu realtime hoặc dữ liệu không nên dựa vào trí nhớ LLM/RAG.

Đã có nền:

- Time/date.
- Weather theo lat/lng, fallback location text.
- FX/tỷ giá, có cấu hình hotel FX nội bộ.
- Hotel config nội bộ.
- Priority giữa nhiều nguồn. Fallback sang nguồn kế tiếp chưa chạy đúng, và `config`/`fallbackTo` của rule chưa được dùng ([live-apis-review-plan.md](live-apis-review-plan.md)).
- Bật/tắt từng API.
- Áp dụng live API cho một/nhiều/toàn bộ khách sạn.
- No-data message có thể localized.

Trang `/live-apis` quản lý cấu hình live API. Settings khách sạn chọn live API nào được áp dụng.

## 4. RAG Knowledge

Admin `/knowledge` hỗ trợ:

- Upload/ingest knowledge.
- Chọn hotel cụ thể, tất cả hotel hoặc clone tài liệu sang nhóm hotel.
- List/filter/paging tài liệu đã upload.
- Xem/edit/delete/copy chunks.
- Health check: chunk trùng theo hotel, chunk quá ngắn/dài, thiếu hotelId, lỗi encoding.
- Test query theo document/hotel.
- Tạo dữ liệu cải thiện RAG từ conversations/survey kém; nếu cần test lại câu trả lời thì đưa thành test case trong `/bot-quality` thay vì tạo runner riêng.

RAG phù hợp cho nội dung tương đối ổn định: chính sách, tiện ích phòng, FAQ, tour, mô tả dịch vụ, thông tin khách sạn.

## 4.1 Bot Quality Test Sets

Admin `/bot-quality` là trang riêng để kiểm tra chất lượng trả lời sau khi sửa RAG/scenario/live API/prompt.

Đã có:

- Lưu test case theo khách sạn trong `bot_quality_test_cases`.
- Tạo test case thủ công với câu hỏi, nguồn kỳ vọng, từ khóa kỳ vọng và ngôn ngữ.
- Chạy từng câu bằng dry-run end-to-end, không ghi conversation thật.
- Runner hỗ trợ `Run current`, `Run & Next`, `Next`, `Auto run` và `Stop`.
- `Auto run` chạy tuần tự concurrency 1 để tránh gây tải đột biến lên LLM offline.
- Lưu `lastResult`, `lastStatus`, `lastRunAt` để so sánh sau mỗi lần chỉnh bot.
- Check cơ bản: nguồn trả lời, keyword kỳ vọng, placeholder/unavailable và mix ngôn ngữ tiếng Việt.

Trang này khác `/routing-tests`: `/routing-tests` kiểm tra route/trigger dự kiến, còn `/bot-quality` chạy thử câu trả lời thực tế bằng dry-run có kiểm soát.

## 5. Scenarios

Scenario dùng cho luồng hội thoại/quảng cáo/CTA có cấu hình.

Trigger hỗ trợ:

- Keyword.
- LLM intent.
- RAG category.
- Always trigger.

Action hỗ trợ:

- RAG search.
- LLM generate.
- Inject template.
- Append CTA.
- Set variable.
- Webhook call.
- Open service form.

Tablet có thể preview/mở URL/video, auto-open sau X giây, và không bật lại liên tục nếu khách đã đóng/ẩn CTA.

Scenario hiện có thêm:

- Versioning/rollback khi tạo/sửa/xóa/import/rollback kịch bản.
- Webhook action chọn được webhook từ registry nội bộ, URL thô chỉ là fallback. URL thô có rủi ro SSRF, plan sửa sẽ bỏ.

Hạn chế đã biết: keyword so khớp chuỗi con sau khi bỏ dấu (ví dụ "món chay" khớp "cháy"), và kịch bản khẩn cấp chạy sau cùng. Xem [scenario-review-plan.md](scenario-review-plan.md).
- Routing Test Center cảnh báo khi scenario trigger trùng service/live API.

## 6. Catalogs và Service Registry

Hệ thống có 2 lớp:

- Platform App: department catalog và mini-app catalog gốc.
- `/catalogs` trong Hospitality Admin: service catalog, status catalog và view-only cho department/mini-app catalog.
- `/hotels/[slug]`: service registry và department áp vào từng khách sạn.

Service Registry hỗ trợ:

- Tên/mô tả/label đa ngôn ngữ.
- Triggers nhiều cụm từ.
- CTA.
- Form schema động.
- Field role chuẩn như `guest_name`, `room_number`, `time_service`, `guest_note`.
- SLA/metadata.
- Gán một hoặc nhiều department xử lý.
- Bật/tắt/ẩn dịch vụ.

Khi khách submit:

- Lưu `ServiceSubmission`.
- Lưu payload gốc.
- Trích `guestNote`/`timeService` nếu có.
- Lưu source API key/session.
- Ghi event audit.
- Gửi Telegram nếu cấu hình.
- Lưu message vào conversations để lifecycle không thiếu ngữ cảnh.

Trang liên quan:

- `/service-submissions`: inbox vận hành, filter service/status từ DB/catalog, bảng động theo payload.
- `/service-audit`: timeline theo từng submission, hiển thị status cuối và lịch sử đổi trạng thái.
- `/supervisor`: màn quản lý nhìn nhanh việc nóng, việc chưa nhận, việc quá ngưỡng, workload, danh sách việc từng nhân viên đang nhận và availability.

## 7. Guest Activity Feed và Guest Inbox

Tablet dùng Guest Activity Feed để khách xem hoạt động phát sinh từ thiết bị/API key của mình:

- Service đang thực hiện.
- Service đã kết thúc trong 2 ngày gần nhất.
- Food-order đang mở/đã kết thúc gần đây.
- Chi tiết món đã đặt: món, số lượng, size/topping/options, ghi chú món.
- Laundry, transport, maintenance và Lost & Found theo API key/session.
- Lost & Found có preview ảnh/video và hủy case giai đoạn sớm ngay trong tablet.

Admin `/guest-inbox` xem guest theo thiết bị/API key:

- List thiết bị/tablet.
- Gom lifecycle/conversation/service/food-order/laundry/transport/maintenance/Lost & Found theo thiết bị.
- Có filter thời gian và phân trang.
- Mini-app đọc SLA/mapping từ Mini App Catalog để highlight hoạt động cần chú ý.

Admin `/supervisor` xem vận hành theo góc quản lý:

- Lọc theo khách sạn và bộ phận.
- Xem việc đang mở, việc chưa nhận, việc quá 15 phút chưa nhận và việc xử lý quá 60 phút.
- Xem workload nhân viên theo hotel membership.
- Xem availability để biết ai đang nhận việc, bận, sắp nghỉ hoặc offwork.
- Mở nhanh sang `/service-submissions` để xử lý chi tiết.

## 8. Restaurant/Food Order

Đã có module restaurant và app `hospitality-food-order`.

Admin `/restaurant` hỗ trợ:

- Danh mục món.
- Món lẻ/combo, ảnh/video, tag, trạng thái bán.
- Size/topping/options bằng form trực quan; JSON chỉ dành cho cấu hình nâng cao.
- Menu và món trong menu, có lịch mở theo ngày/giờ.
- Món hết hàng tạm thời.
- Cảnh báo combo chứa món lẻ đang hết hàng.
- Bàn/QR theo hotel/tableCode.
- Orders, bếp/bar view, lọc theo khu xử lý, hiển thị món/options/ghi chú món ngay trong bảng.
- Dining session/bill session gom nhiều lần gọi món.
- Payment tách riêng khỏi service status.
- In bill theo dining session khi order cùng bill.
- Timeline/audit order và bill.
- Báo cáo món bán chạy, doanh thu, gán/gỡ bestseller từ dữ liệu bán thực tế.

Food-order app hỗ trợ:

- Mở theo QR/tableCode.
- Mở từ tablet bằng runtime `apiUrl`, `hotelId`, `sessionId` và `miniAppToken` (không gắn API key lên URL; token tự làm mới).
- Chọn nhiều menu trong cùng giỏ.
- Đa ngôn ngữ Việt/Anh cho UI, menu, món, option.
- Chọn món/combo, size/topping/options.
- Gửi order theo bàn, ăn tại nhà hàng, giao phòng hoặc đặt từ tablet/online.
- Giữ guest info trong phiên khi gọi thêm món.
- Gộp nhiều lần gọi món vào dining session mở nếu chưa hoàn tất.
- Order lưu snapshot món/giá/menu/options để bảo toàn lịch sử.

Voice-bot hỗ trợ hỏi menu hôm nay/buổi sáng/buổi trưa/buổi tối bằng Restaurant API. Nếu Restaurant API có dữ liệu phù hợp thì không dùng RAG menu/food/restaurant cùng lúc.

Hạn chế đã biết ([restaurant-vietqr-review-plan.md](restaurant-vietqr-review-plan.md)): đợt sửa 1 đã vá bảo mật webhook, order và mini-app token (nhánh `fix/restaurant-vietqr-batch1`). Còn lại: QR bàn chứa key và bill gộp theo bàn (chờ phiên bàn T2); chưa có tra soát lệch tiền, phí phục vụ, VAT; báo cáo doanh thu bỏ qua bill trả một phần.

## 8.1 Laundry Mini App

Đã có module laundry và app `hospitality-laundry`.

MVP hiện có:

- Admin `/laundry` quản lý nhóm đồ, loại quần áo/đồ giặt, bảng giá theo loại giặt.
- Admin `/laundry` có tab Orders, Bills và Báo cáo cho order/bill giặt là.
- Guest API `/v1/laundry/catalog` và `/v1/laundry/orders`.
- Mini App Catalog key `laundry`, URL dev `http://localhost:5176`.
- Mini app tối ưu cho tablet iframe: layout một cột, giỏ hàng sticky dưới đáy, bottom sheet để kiểm tra giỏ và gửi order.
- Trigger chat: `giặt là`, `giặt đồ`, `giặt quần áo`, `laundry`, `wash clothes`.
- Order lưu snapshot tên/giá từng dòng để sửa bảng giá sau này không làm lệch lịch sử.

## 9. Identity, user và API key actors

Hệ thống đã có identity core cho user thật:

- Login bằng username, email hoặc phone + password qua `/v1/auth/login`.
- JWT access token ngắn hạn.
- Refresh token lưu hash trong DB và rotate khi refresh.
- Role/permission theo RBAC.
- Hotel membership và department scope theo ABAC nhẹ.
- API quản lý user nhẹ theo khách sạn ở `/v1/admin/hotels/:slug/users`.
- Platform App hiển thị user toàn cục, mỗi user có nhiều hotel memberships.
- User profile tách bảng riêng `identity_user_profiles` để lưu avatar, Telegram, Zalo, Facebook và cấu hình notification cá nhân.
- Log thay đổi profile/password lưu ở `identity_user_profile_events` để phục vụ audit bảo mật.
- Admin có trang `/account` cho user tự sửa thông tin cá nhân, kênh thông báo và đổi mật khẩu.

API key vẫn dùng cho tablet/integration và giai đoạn staff device tạm.

API key types:

- `tablet`
- `staff_device`
- `integration`
- `readonly`

Tablet cần:

- `chat:write`
- `service:submit`

Staff/integration có thể có:

- `service:read`
- `service:status:update`

Khi staff app dùng user login, audit nên ưu tiên `userId/userName`, đồng thời vẫn giữ API key nếu cần biết thiết bị/kênh.

Audit actor hiện tại:

- Service submission status đổi từ admin lưu actor object gồm `source`, `userId`, `username`, `email`, `displayName`, `role` nếu có user JWT.
- Restaurant/food-order status, payment và dining session event lưu actor label lấy từ user JWT thay vì chuỗi `admin` cố định.
- Tablet/guest flow vẫn lưu actor theo API key/session, không yêu cầu khách đăng nhập.

Hospitality Admin đã bắt đầu dùng identity mới:

- Login ưu tiên `/v1/auth/login` bằng username/email/phone, vẫn fallback `/v1/admin/login` để bootstrap bằng env admin.
- Sidebar đọc `/v1/auth/me` để ẩn/hiện menu theo permission cơ bản.
- `/v1/admin/hotels` lọc theo `hotelIds` của user membership; env admin vẫn thấy toàn bộ.
- Các endpoint nghiệp vụ chính đã gắn `PermissionGuard`: knowledge, scenario, live API, service, API key, analytics, webhook và restaurant/food-order.
- `PermissionGuard` cũng kiểm tra hotel scope từ `slug`, `hotelSlug`, `hotelId`, `targetSlug`, `hotelIds`, `targetHotelIds` để tránh user thao tác ngoài membership.

Hạn chế đã biết ([rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md)):
- Permission bị gộp phẳng qua mọi membership.
- Route chỉ có `:id`, hoặc không truyền hotel, thì không bị kiểm tra phạm vi khách sạn.
- `hotelIds` dạng chuỗi bị bỏ qua.
- API key lưu plaintext.
- Scope mặc định thực tế của API key xem trong `api-key-actors-and-scopes.md`. Tablet có thêm `miniapp:<app>:create/read`, staff device có thêm các scope mini-app.

## 10. Staff Inbox

Đã có Staff Inbox nhẹ theo user login/JWT:

- Department lấy từ DB catalog/hotel department và membership của user, không hardcode.
- `/v1/staff/me/inbox` gom service submissions, food orders và laundry orders theo quyền `service:*`, `miniapp:food_order:*`, `miniapp:laundry:*`.
- Staff có thể đổi trạng thái, thêm note; audit ưu tiên actor từ user JWT.
- Staff có thể nhận việc mini-app; backend lưu assignment trong metadata order để `Việc của tôi`, `/supervisor` và báo cáo workload tính đúng người đang xử lý.
- User chỉ thấy khách sạn/bộ phận trong membership; `all` nghĩa là toàn bộ bộ phận trong phạm vi user được gán.
- `/v1/staff/inbox` bằng `staff_device` API key vẫn giữ lại làm fallback cho thiết bị/integration.
- Admin có trang `/staff-inbox` cho quản lý vận hành trong admin.
- App `hospitality-staff` đã có flow nhân viên tối giản: inbox, notification, profile, availability, lọc nhanh quá hạn/sắp hạn và lịch sử việc của tôi.

## 11. Lifecycle, conversations và survey

Conversations được gom theo lifecycle/session.

Admin `/conversations` xem:

- Lifecycle.
- Câu hỏi đầu tiên thay cho session raw.
- Messages trong lifecycle.
- Survey nếu có.

Đóng phiên:

- Không đóng ngay khi tắt browser.
- Dùng timeout để close nếu mất tương tác.
- Nếu khách bấm dừng phiên, tablet xác nhận trước.

## 12. Webhooks và notification

Webhooks là kênh gửi event ra ngoài khi có sự kiện như conversation/service event. Nếu chưa cấu hình webhook, hệ thống vẫn xử lý nội bộ bình thường.

Notification Telegram hiện dùng cho service submission và có thể mở rộng theo service/order/SLA.

Notification nội bộ đã có nền riêng:

- Bảng `notifications` lưu thông báo trong app theo khách sạn, user, department, role, source và priority.
- Bảng `notification_deliveries` lưu log gửi theo channel; hiện channel `app` là nền mặc định.
- Bảng `notification_rules` là nền cấu hình rule nâng cao cho event/status/SLA/department/channel.
- API `/v1/notifications` cho user xem inbox, unread count, đánh dấu đã đọc và lưu trữ.
- Admin có trang `/notifications` và badge số chưa đọc trong sidebar.
- Rule engine bước đầu đã tự tạo notification khi service submission được gửi/hủy/đổi trạng thái và khi food-order được gửi/hủy/đổi trạng thái/thanh toán.
- Nếu chưa có `notification_rules`, hệ thống dùng rule mặc định theo department của service hoặc department `restaurant` cho food-order.
- Nếu có `notification_rules`, engine match theo `eventType`, `sourceType`, `status`, `paymentStatus`, `serviceKey`, `departmentKey` và gửi theo target user/department/hotel.

SLA scanner đã có: cron mỗi phút tạo các event `service.escalation.*` (xem `notification-rules-and-service-assignment.md` mục 16). Hạn chế: chỉ xét 100 việc cũ nhất, và chạy trùng khi có nhiều instance.

Các phần sẽ nối tiếp:

- Channel ngoài như Telegram/Zalo/Facebook/email theo profile cá nhân. Hiện chỉ lưu trong profile, chưa gửi.
- Escalation theo cá nhân, role, ca làm việc và availability.

## 13. Hướng mở rộng còn lại

Các hướng chưa nên xem là đã xong:

1. Smart assignment: gợi ý người nhận việc dựa trên workload, availability, department và lịch offwork.
2. Ops dashboard realtime sâu hơn cấp khách sạn/chuỗi: service/order đang chờ, thiết bị hoạt động, survey xấu, notification lỗi.
3. Notification channel ngoài app: Telegram/Zalo/Facebook/email theo profile cá nhân.
4. Billing/invoice sâu hơn theo thực tế vận hành.
5. Mini-app adapter cho spa/tour. Adapter cho food-order, laundry, transport, maintenance và lost-found đã có.
6. Voice ordering sâu hơn: bot gom món/số lượng/options rồi mở food-order đúng context.
7. KPI/report chính thức khi workflow nhân sự ổn định và được khách sạn xác nhận.

Tạm tránh:

- Hardcode thêm service/status/department/mini-app trong UI.
- Tạo app riêng cho nghiệp vụ chỉ cần form động.
- Gắn KPI cá nhân chính thức trước khi khách sạn xác nhận quy trình vận hành.
