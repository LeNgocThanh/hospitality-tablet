# Tổng hợp rà soát backend và các câu hỏi cần chốt

Cập nhật: 2026-12-18 (đã chốt Q1–Q3, Q5, Q21, Q22; Q4 để sau; thêm review restaurant/food-order + VietQR, câu hỏi Q25–Q30; đã chốt Q25–Q30 trừ chi tiết phụ thuộc Q24). Trạng thái: **đã review, chưa code**.

Tài liệu này gom kết quả các đợt review code thực tế, thứ tự sửa đề xuất và những câu hỏi cần chủ dự án chốt trước khi code.

Quy ước của giai đoạn này:
- Sửa và cập nhật cái đang có, **chưa làm tính năng mới**.
- Ưu tiên ngôn ngữ: **Việt, English** → Trung, Nhật → Hàn, Pháp, Đức… Các ngôn ngữ sau được bật dần bằng cấu hình.
- Chi tiết từng phần nằm trong các file `*-review-plan.md`. File này chỉ tóm tắt, không lặp lại toàn bộ.

## 1. Các phần đã review

Cột "Rất cao/Cao" là số vấn đề ở mức Rất cao hoặc Cao, đếm gần đúng.

| Phần | Plan chi tiết | Rất cao/Cao | Vấn đề đáng chú ý nhất |
|---|---|---|---|
| STT/TTS | [stt-tts-review-plan.md](stt-tts-review-plan.md) | 6 | Tablet gửi webm nhưng đặt tên `.wav`. Backend và Piper lệch tên giọng tiếng Việt. Chuẩn hóa transcript dùng prompt của trợ lý khách. |
| LLM và orchestrator | [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md) | 12 | Không có mini-app ứng viên thì không xét tới service (A1). Regex `\b` hỏng với tiếng Việt. Gọi Ollama không có timeout. Mỗi lượt gọi LLM 3–4 lần. Test orchestrator không compile. |
| RAG | [rag-review-plan.md](rag-review-plan.md) | 9 | Lọc cứng theo ngôn ngữ. Không có chunk thì LLM bịa. Chunker cắt giữa chữ. Upload có lỗi path traversal. IDOR theo documentId. |
| Scenario | [scenario-review-plan.md](scenario-review-plan.md) | 8 | Keyword so theo chuỗi con: "món chay" ra thông báo **khẩn cấp**. Khẩn cấp chạy sau cùng và không báo nhân viên. IDOR theo `:id`. `webhook_call` nhận URL tự do. |
| Live APIs | [live-apis-review-plan.md](live-apis-review-plan.md) | 6 | `config`/`fallbackTo` không được dùng. Hỏi "ngày kia" ra thời tiết ngày mai. Open-Meteo bản free chỉ cho phi thương mại. Tỷ giá trả mid-market chứ không phải giá quầy. |
| Session và analytics | [session-analytics-review-plan.md](session-analytics-review-plan.md) | 7 | **Secret của hotel bị chép vào context session và lộ qua staff API.** `saveConversations=false` bị bỏ qua. Override bot mode mất sau 1 tin của khách. |
| Notifications và human-in-the-loop | [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md) | 11 | API key tablet nghe được hội thoại cả khách sạn. Draft AI gửi tới tablet. Không có SLA hay người phụ trách cho handoff. Duyệt draft không nguyên tử. |
| RBAC, identity, auth | [rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md) | 10 | **Quyền gộp phẳng qua mọi khách sạn.** IDOR ở api-key và webhook. Hotel admin sửa được catalog toàn platform. API key lưu plaintext. Secret mặc định. |
| Hotel và service registry | [hotel-service-registry-review-plan.md](hotel-service-registry-review-plan.md) | 14 | **Tablet tự khớp trigger ở client: "Phòng có wifi không?" mở form báo hỏng** (trigger `hỏng` khớp "không"). Tablet thấy service đang tắt kèm SOP nội bộ. Payload không được validate. Khách sau thấy yêu cầu của khách trước. Giờ phục vụ lệch 7 tiếng (UTC). Seed catalog chạy trên mỗi tin nhắn và ghi đè chỉnh sửa của admin. Lưu settings mất `routingPriorities`/`signage`. |
| Laundry | [laundry-review-plan.md](laundry-review-plan.md) | 9 | **Route mini-app khách không kiểm scope: token QR bàn nhà hàng (công khai) tạo được order giặt là.** Khách đổi được số phòng dù tablet gắn phòng, chọn được giá của món khác. Xác nhận tay giao dịch chuyển thiếu vẫn đánh dấu "đã trả đủ". Không có bước kiểm đồ, giờ lấy/trả, thông báo cho staff. |
| Restaurant/food-order và VietQR | [restaurant-vietqr-review-plan.md](restaurant-vietqr-review-plan.md) | 20 | **Webhook VietQR không bắt buộc secret: ai cũng đánh dấu được bill "đã thanh toán".** Payload Casso/SePay thật bị ValidationPipe xóa nên tự đối soát không chạy. Khách tự chọn phòng/bàn/bill để ghi order và xem, hủy bill bàn khác bằng `tableCode` trên query. API key nằm trên URL mini-app. Order rỗng hoặc `quantity` NaN. Menu và promotion theo giờ UTC. |

**Chưa review** (đợt sau):
- mini-app: transport, maintenance, lost-found;
- signage; expense approvals;
- operations reports và Admin Insight Bot;
- staff availability và attendance;
- PMS;
- các frontend (admin, platform-admin, tablet, staff, staff-mobile, mini-app);
- hạ tầng và deploy (`voice-bot-infra`).

## 2. Lỗi xuyên suốt nhiều module

Các lỗi dưới đây lặp lại ở nhiều nơi, nên sửa **một lần ở chỗ dùng chung** thay vì vá từng module:

1. **Phạm vi khách sạn (multi-tenant).** Lỗi xuất hiện ở các dạng:
   - tin `hotelId` trong body;
   - route `/:id` không đối chiếu khách sạn;
   - bỏ trống `hotelSlug` là ra dữ liệu mọi khách sạn;
   - quyền bị gộp phẳng.
   
   Gốc nằm ở RBAC A1–A3. Cần một helper chung kiểu "lấy bản ghi theo id **và** hotel" và guard tính quyền theo từng khách sạn.
2. **Secret nằm trong `hotel.settings`.** Các secret gồm webhook secret VietQR và Telegram bot token. Hậu quả: bị chép vào context session, trả ra API, ghi được bởi hotel admin. Cần kho secret riêng, và **đổi secret** sau khi sửa.
3. **Gọi LLM không đúng chỗ:**
   - tác vụ nội bộ (chuẩn hóa STT, tóm tắt, scenario, internal RAG) dùng system prompt của trợ lý khách;
   - nhiều nơi tự tạo OpenAI client, không có timeout (mặc định SDK 10 phút + 2 lần retry);
   - quá nhiều lần gọi LLM cho mỗi tin nhắn.
   
   Cần `LlmService.chat()` cho khách, `complete()`/`json()` cho tác vụ nội bộ, và một client duy nhất có timeout.
4. **Xử lý text tiếng Việt** (thêm: tablet cũng tự khớp trigger ở client, xem hotel-service-registry A1):
   - regex `\b` không hoạt động với chữ có dấu;
   - so khớp chuỗi con sau khi bỏ dấu ("cháy" → "chay");
   - mỗi module tự viết một hàm normalize riêng.
   
   Cần **một bộ normalize và so khớp theo token** dùng chung cho orchestrator, scenario, service trigger và mini-app trigger.
5. **Xóa rồi mới ghi lại, không có transaction:** `replaceLiveApis`, `updateDocument` của RAG, ghi đè context session.
6. **Cache, cron, lock chỉ nằm trong 1 process:** cache scenario, cron escalation, session in-memory. Chạy nhiều instance sẽ lệch hoặc chạy trùng.
7. **Múi giờ:** giờ phục vụ, SLA và báo cáo theo ngày đang tính theo UTC của server, không theo `settings.timezone` của khách sạn (hotel-service-registry C1, session-analytics `byDay`).
8. **Seed và cấu hình chạy trong đường đọc:** `ensureDefaultCatalogs` chạy trên mỗi tin nhắn. DTO settings làm mất key một cách im lặng (hotel-service-registry D1, D2).
9. **Route mini-app khách không kiểm scope** (laundry A1): `ApiKeyGuard` chỉ kiểm key/token hợp lệ, không kiểm `miniapp:<app>:create/read`. Token của app này (ví dụ QR bàn nhà hàng) gọi được API của app khác (laundry, transport, maintenance, lost-found). Cần decorator scope chung cho mọi route khách và test quét route.
   - **Đã sửa (đợt 1 laundry, 2026-12-22):** `@GuestScope` + `GuestScopeGuard` (`apps/gateway/src/auth/guest-scope.guard.ts`) gắn cho restaurant, laundry, transport, maintenance, lost-found và 3 route huỷ trên tablet trong `voice-chat.controller`. Route quên khai scope bị chặn; test quét mọi route khách. Các route còn lại của `voice-chat.controller` (chat, dịch vụ, phiên…) chưa dùng guard này, để lại cho phần RBAC.
10. **Thiếu test:** test orchestrator không compile. Chưa có bảng test định tuyến vi/en. Chưa có test phân quyền theo khách sạn.

## 3. Giai đoạn 0 – Bảo mật chung (làm trước mọi thứ khác)

Gom từ Giai đoạn 0 của các plan. Thứ tự dưới đây là thứ tự đề xuất làm.

### 0.1 Mô hình quyền theo khách sạn

- Quyền tính theo từng khách sạn (`permissionsByHotel`).
- Role tra theo `(hotelId, roleKey)`.
- Không tìm thấy hotel trong request thì không cho qua mặc định.

→ [RBAC A1–A3](rbac-identity-auth-review-plan.md)

### 0.2 Bịt IDOR theo id

Bản ghi phải thuộc đúng khách sạn của người gọi. Danh sách cần sửa:

| Chỗ | Plan |
|---|---|
| API key `PUT/DELETE /v1/admin/api-keys/:id` | RBAC B1 |
| Webhook `rotate-secret`, `deliveries`, `delete` | RBAC B2 |
| Tài liệu RAG và Internal RAG theo `documentId` | RAG B2 |
| Scenario theo `:id` (sửa, xóa, toggle, rollback, clone, reorder) | Scenario B1 |
| Session memory `/v1/session/:sessionId` | Session A3 |
| Chat dùng `dto.hotelId` | LLM D1 |
| WebSocket/SSE: API key chỉ subscribe đúng session của mình | Notifications A1 |

### 0.3 Chặn rò dữ liệu khác khách sạn

- `service-audit` và `service-submissions/meta` không có `hotelSlug` (RBAC B3).
- `rag/documents` và `rag/quality` không có `hotelId` (RAG B4).
- `extractHotelIds` bỏ qua giá trị dạng chuỗi (RAG B3).
- Catalog theo mô hình **default của platform + bản ghi đè của khách sạn** (đã chốt Q3, chi tiết ở mục 3.1). Hotel admin chỉ sửa bản ghi đè của khách sạn mình. Bản default chỉ `platform:manage` được sửa (RBAC B4).

### 0.4 Secret

- Tách secret khỏi `hotel.settings` và khỏi context session (Session A1, Notifications A3, RBAC B6).
- Dọn `context.hotelSettings` đang có trong DB.
- **Đổi** các secret sau: webhook secret VietQR, Telegram bot token, webhook secret.
- Vì chưa có dữ liệu thật (Q1), không cần đổi gấp. Chỉ cần làm một lần **trước khi go-live**, và không dùng lại secret đang có trong môi trường dev.

### 0.5 Cấu hình an toàn

- Production mà `JWT_SECRET` hoặc `ADMIN_PASSWORD` yếu hoặc còn mặc định thì app không khởi động (RBAC C1).
- API key lưu hash, chỉ hiện đầy đủ một lần khi tạo (RBAC C3).

### 0.6 Đầu vào nguy hiểm

- Upload RAG: dùng tên file ngẫu nhiên, giới hạn kích thước và đuôi file (RAG B1).
- Giới hạn kích thước audio upload (STT).
- `webhook_call` của scenario chỉ dùng webhook trong registry, chặn IP nội bộ (Scenario B2, B3).

### 0.7 Quyền riêng tư

- Tôn trọng `saveConversations` ở mọi nơi lưu text (Session A2, Notifications A4).
- Draft và `meta` nội bộ không được gửi tới tablet (Notifications A2).
- Có chính sách thời gian lưu hội thoại (Session A4): **mặc định 30 ngày**, chỉnh được trong hotel settings (đã chốt Q5).

### 0.8 An toàn cho khách

Khẩn cấp là lớp riêng, chạy **đầu tiên**:
- so khớp theo từ;
- chạy ở mọi bot mode;
- luôn báo nhân viên;
- số điện thoại lấy từ cấu hình hotel, số cứu hỏa 114.

→ Scenario A1–A3

Người nhận, kênh và số điện thoại sẽ quyết định sau (Q4). Trong Giai đoạn 0 vẫn làm phần không phụ thuộc Q4:
- so khớp theo từ;
- chạy đầu tiên, ở mọi bot mode;
- bỏ số giả trong template.

Người nhận tạm thời là bộ phận `frontdesk` qua rule notification hiện có. Thiết kế để cấu hình được, đổi sau mà không phải sửa code.

### 3.1 Ảnh hưởng của các quyết định đã chốt lên Giai đoạn 0

**Q1 – Chưa có khách sạn và dữ liệu thật:**
- Giai đoạn 0 vẫn làm đầu tiên, nhưng là việc **trước go-live**, không phải vá nóng production.
- Không cần migration chuyển đổi dữ liệu cẩn thận. Được phép đổi schema trực tiếp và **reset hoặc seed lại DB dev** khi cần, áp dụng cho:
  - token và actor theo hotel;
  - API key lưu hash (tạo lại key mới, không cần script hash key cũ);
  - dọn `context.hotelSettings` (xóa dữ liệu session dev);
  - tách secret khỏi settings.
- Tận dụng giai đoạn này để chọn thiết kế đúng ngay, không cần giữ tương thích ngược với dữ liệu cũ. Vẫn giữ tương thích API với các frontend đang có, hoặc sửa frontend cùng đợt.
- Cần một **checklist go-live**: secret mới, `JWT_SECRET`/`ADMIN_PASSWORD` mạnh, tắt hoặc giới hạn env admin, giấy phép Open-Meteo, CORS whitelist.

**Q2 – Sẽ có user làm ở nhiều khách sạn với role khác nhau:**
- Tách quyền theo từng khách sạn (RBAC A1) là **bắt buộc**, không phải tùy chọn.
- Token mang `permissionsByHotel`. Guard và mọi chỗ gọi `assertHotelPermission`/`assertAssignable` kiểm tra quyền **của đúng khách sạn đang thao tác**.
- Frontend admin và staff cần biết khách sạn đang chọn, và ẩn/hiện menu theo quyền của khách sạn đó.
- Thêm test: một user là `hotel_admin` ở A và `housekeeping_staff` ở B chỉ có quyền đúng theo từng nơi.
- Màn tổng hợp nhiều khách sạn (quản lý chuỗi): chỉ trả dữ liệu của các khách sạn mà user có quyền đọc tương ứng.

**Q3 – Catalog: default chung của platform, khách sạn có thì ghi đè:**

Nguyên lý chung:
- Platform giữ **bản default** cho mỗi catalog.
- Khách sạn có thể có **bản ghi đè** theo cùng key.
- Lúc đọc thì **gộp**: lấy default, đè các trường khách sạn đã ghi đè, áp bật/tắt của khách sạn.
- Mỗi loại catalog có danh sách trường được phép ghi đè riêng.

Hiện trạng code và đề xuất cho từng loại (cần anh/chị xác nhận cột "Được ghi đè"):

| Catalog | Hiện trạng code | Được ghi đè (đề xuất) | Không được ghi đè |
|---|---|---|---|
| Bộ phận (`department_catalogs`) | Đã có lớp khách sạn `hotel_departments`, nhưng là **bản sao** chứ không phải ghi đè | tên, mô tả, icon, màu, bật/tắt, thứ tự | `departmentKey` |
| Dịch vụ (`service_catalogs`) | Catalog là template; khách sạn tạo `service_registry` riêng (đã là bản riêng) | gần như toàn bộ: form, trigger, SLA, playbook, giá | `catalogKey` để truy vết nguồn |
| Trạng thái (`status_catalogs`) | **Chỉ có bản chung**, không có lớp khách sạn | nhãn đa ngôn ngữ, màu, thứ tự, ẩn trạng thái không dùng | `statusKey`, nhóm trạng thái và luồng chuyển trạng thái, vì code và báo cáo phụ thuộc |
| Mini-app (`mini_app_catalogs`) | **Chỉ có bản chung** và cờ `enabled` toàn cục; khách sạn không bật/tắt riêng được | bật/tắt theo khách sạn, nhãn, icon, trigger keyword, routing priority, SLA, department nhận việc, cấu hình riêng | `appKey`, URL/route, permission, status workflow |

Việc cần làm theo quyết định này:
- Thêm bảng ghi đè cho trạng thái và mini-app, ví dụ `hotel_status_overrides(hotelId, statusKey, …)` và `hotel_mini_app_overrides(hotelId, appKey, enabled, overrides jsonb)`. Một hàm `resolveCatalog(hotelId, type)` gộp default với bản ghi đè.
- Bộ phận: chuyển `hotel_departments` sang nghĩa ghi đè (chỉ lưu trường khác default + bật/tắt), hoặc giữ bản sao nhưng có nút "đồng bộ từ default". Vì chưa có dữ liệu thật, đề xuất chuyển hẳn sang ghi đè.
- Quyền: `catalog:manage` của hotel admin đổi nghĩa thành "quản lý bản ghi đè của khách sạn mình", có kiểm tra phạm vi khách sạn. Sửa default cần `platform:manage`, và chỉ làm trên Platform App.
- Mọi nơi đọc catalog (tablet, staff, admin, orchestrator, báo cáo) đọc qua `resolveCatalog`, không đọc bảng default trực tiếp.

### 0.8b Khớp trigger dịch vụ (an toàn cho khách, đang lỗi thật)

- Bỏ việc khớp trigger ở tablet (đã chốt Q22). Backend dùng bộ so khớp theo token dùng chung.
- **Làm cùng lúc** với orchestrator A1 (không sửa A1 trước), xem hotel-service-registry A1–A3.
- Route dịch vụ của tablet:
  - chỉ trả service đang bật, không kèm metadata nội bộ;
  - submit kiểm tra scope và validate payload theo form;
  - "yêu cầu của tôi" theo **lượt lưu trú (`stayId`)**, không theo API key (hotel-service-registry B1–B4, đã chốt Q21).
- Không xóa cứng service đã có submission (C3). Sửa DTO settings đang làm mất key (D2).

### 0.8c Thanh toán và order của khách (trước khi bật VietQR hoặc QR bàn)

**Tiến độ:** đã code trên nhánh `fix/restaurant-vietqr-batch1` (chưa merge). QR bàn không chứa key, phiên bàn T2, màn Bàn trên staff app và cảnh báo bàn mở lâu code ngày 2026-12-22. Đã rà soát đồng bộ admin, staff web/mobile, tablet, mini-app theo luồng mới. Công nợ phòng R1 hoãn, làm cùng module PMS đầy đủ. Chi tiết ở mục "Tiến độ" của [plan restaurant](restaurant-vietqr-review-plan.md).

- Webhook VietQR bắt buộc secret qua header (hoặc xác thực gốc của SePay/Casso), so sánh constant-time, không trả bill trong response (Restaurant A1, A4, A6).
- Nhận đúng payload Casso/SePay (bỏ whitelist DTO ở route webhook), lọc giao dịch tiền ra (A3, A8).
- Xác nhận thanh toán idempotent trong transaction DB, unique theo mã giao dịch; xác nhận tay chỉ một lần (A5, A7).
- Mã bill ngẫu nhiên, không ký tự `-`; nội dung chuyển khoản không chứa tên khách (A2, A9).
- Phòng, bàn và bill của order lấy từ context của key/token, không lấy từ client. Bỏ quyền xem/hủy bill bằng `tableCode`/`sessionId` trên query. Mini-app token không cho client đè context (B1–B3, B5).
- Không truyền API key trên URL mini-app và QR bàn (B4).
- Validate `items`, từ chối order rỗng, chỉ nhận món thuộc menu đang mở (C1–C3).
- Chung cho mọi mini-app có thanh toán: laundry dùng cùng webhook nên cũng được vá theo.

**Đợt 2 (2026-12-18, cùng nhánh, đã commit):** tra soát tiền vào theo Q28 (ghi đúng số nhận, thiếu/thừa/lệch nhỏ/không khớp, danh sách cần tra soát, thông báo), phí phục vụ và VAT theo Q29, tiền chỉ ghi ở bill kèm hoàn tiền có lý do, chuyển trạng thái order có kiểm soát, promotion nguyên tử, `createOrder` trong transaction, báo cáo từ dòng thanh toán theo ngày khách sạn, payload VietQR tự sinh và app khách tự vẽ QR, kiểm option. Đợt 3 (2026-12-22): phiên bàn T2, staff app Mở bàn/Xác nhận order, cảnh báo bàn mở lâu. Còn lại: công nợ phòng R1, hoãn tới module PMS.

### 0.9 Lưới an toàn trước khi sửa tiếp

- Sửa để test orchestrator compile được (LLM C3).
- Thêm bảng test định tuyến vi/en.
- Thêm ma trận test phân quyền theo khách sạn.

## 4. Lộ trình đề xuất sau Giai đoạn 0

| Đợt | Nội dung | Nguồn |
|---|---|---|
| 1 | **Đúng cho tiếng Việt và English.** Bộ normalize và so khớp dùng chung. Định tuyến xét mini-app và service cùng lúc. Nhận diện vi/en. Chunker RAG mới, bỏ lọc cứng ngôn ngữ. STT/TTS vi/en: mime, giọng, `VOICE_ENABLED_LANGS=vi,en`. | LLM Gđ1, RAG Gđ1, Scenario Gđ1, STT/TTS Gđ1 |
| 2 | **LLM nhanh và ổn định.** Timeout. Tách `chat`/`complete`/`json`. Giảm số lần gọi LLM mỗi lượt. Scenario không gọi LLM lần hai. LLM lỗi thì trả câu xin lỗi hoặc handoff. | LLM Gđ2, Scenario Gđ2 |
| 3 | **Token và phiên đăng nhập.** Kiểm tra `tokenVersion`, tách loại token, chống dò mật khẩu ở login, chuẩn hóa refresh token. | RBAC Gđ1 |
| 4 | **Session và lifecycle.** Không ghi đè context. Sửa đếm lượt (`turns`). Survey. Thời hạn của session. | Session Gđ1–2 |
| 5 | **Human-in-the-loop vận hành thật.** Nhận chat. SLA handoff. Duyệt draft nguyên tử. Tin của nhân viên được ghi vào memory hội thoại. Kênh ngoài app. | Notifications Gđ1–2 |
| 6 | **Live APIs.** Rule chạy đúng `config`/`fallbackTo`. Nguồn thời tiết và tỷ giá theo quyết định ở mục 5. Endpoint chạy thử rule. Tách `libs/live-facts`. | Live APIs |
| 7 | **Dọn cấu trúc.** Một pipeline thật/dry-run. Tách orchestrator. Gộp kiểm tra quyền API key và user. Đổi sang mặc định deny. | LLM Gđ3, RBAC Gđ2 |
| 7b | **Food-order và thanh toán đúng nghiệp vụ.** Múi giờ khách sạn cho menu và promotion. Phiên bàn, bill gắn `stayId`. Thanh toán một nguồn sự thật (`dining_payments`), hoàn tiền. Chuyển trạng thái order. Promotion nguyên tử. Thông báo khi có tiền vào. Tự sinh QR. Phí phục vụ và VAT theo Q29. | Restaurant Gđ1 |
| 8 | **Frontend và hạ tầng.** Refresh token dùng cookie httpOnly. CORS whitelist, helmet. Dọn `.env` của các frontend. | RBAC Gđ3 |
| 9 | **Ngôn ngữ đợt 2: Trung, Nhật.** Sau đó Hàn, Pháp, Đức. | Các plan, phần "giai đoạn ngôn ngữ sau" |

## 5. Câu hỏi cần chốt

Khi đã có câu trả lời, ghi kết quả vào cột "Quyết định" và cập nhật plan liên quan. Câu nào chưa có quyết định là **chưa chốt**.

### 5.1 Cần chốt trước Giai đoạn 0

| # | Câu hỏi | Vì sao cần | Plan | Quyết định |
|---|---|---|---|---|
| Q1 | Hệ thống đã chạy với **khách sạn thật và dữ liệu thật** chưa? Có bao nhiêu khách sạn? | Quyết định mức khẩn cấp: đổi secret ngay hay không, có cần migration dữ liệu cẩn thận hay không. | tất cả | **Đã chốt 2026-12-18:** chưa chạy với khách sạn hay dữ liệu thật. Giai đoạn 0 là việc trước go-live; được reset DB dev, không cần migration dữ liệu (mục 3.1). |
| Q2 | Có user nào làm ở **nhiều khách sạn với các role khác nhau** không (ví dụ quản lý chuỗi)? | Quyết định cách chuyển đổi khi tách quyền theo khách sạn. | RBAC A1 | **Đã chốt 2026-12-18:** sẽ có. Quyền theo từng khách sạn là bắt buộc (mục 3.1). |
| Q3 | Catalog (dịch vụ, trạng thái, bộ phận, mini-app) do **platform quản lý chung**, hay mỗi khách sạn được tùy biến bản riêng? | Quyết định bỏ hay đổi nghĩa quyền `catalog:manage` của hotel admin. | RBAC B4 | **Đã chốt 2026-12-18:** tùy loại catalog. Platform có default chung; khách sạn có thì ghi đè lên default. Danh sách trường được ghi đè ở mục 3.1 cần xác nhận. |
| Q4 | Khi khách báo **khẩn cấp**, thông báo gửi cho ai (lễ tân, an ninh, quản lý trực), qua kênh nào? Số điện thoại lễ tân và an ninh lấy từ đâu? | Lớp khẩn cấp mới bắt buộc có người nhận và số thật. | Scenario A2, A3 | **Để sau.** Tạm thời gửi cho `frontdesk` qua rule, thiết kế để cấu hình được (mục 0.8). Phải chốt trước go-live. |
| Q5 | Thời gian lưu hội thoại mặc định là bao nhiêu ngày? Hết hạn thì xóa hay ẩn danh? | Quyền riêng tư và dung lượng DB. | Session A4 | **Đã chốt 2026-12-18:** mặc định **30 ngày**, chỉnh được theo khách sạn trong settings. Xóa hay ẩn danh khi hết hạn: đề xuất **ẩn danh** (xóa text và PII, giữ số liệu thống kê); chờ xác nhận. |

### 5.2 Cần chốt trước đợt 1–3

| # | Câu hỏi | Vì sao cần | Plan | Quyết định |
|---|---|---|---|---|
| Q6 | Trên VPS đang cài giọng Piper tiếng Việt nào: `vais1000` hay `vivos`? | Backend và infra đang ghi hai tên khác nhau. | STT/TTS | |
| Q7 | Production có dùng **cloud fallback** (Gemini cho LLM/STT, Azure cho TTS) không? Nếu có thì chấp nhận gửi dữ liệu khách ra dịch vụ ngoài và chịu chi phí. | Quyết định có đầu tư circuit breaker và nâng SDK Gemini hay tắt hẳn. | STT/TTS Gđ2, LLM Gđ4 | |
| Q8 | LLM lỗi hoặc quá chậm thì bot **tự chuyển cho nhân viên**, hay chỉ xin lỗi và mời hỏi lại? | Hành vi mặc định khi Ollama gặp sự cố. | LLM B6 | |
| Q9 | Còn dùng login env admin (`/v1/admin/login`) trong vận hành không, hay mọi người đã đăng nhập bằng user thật? | Có thể tắt env admin sau bootstrap. | RBAC C9 | |
| Q10 | Thiết bị staff **dùng chung ở quầy** có cần đổi trạng thái thanh toán không? | Bỏ scope `*:payment:update` mặc định, hoặc bắt nhập PIN nhân viên. | RBAC D2 | |

### 5.3 Cần chốt trước đợt 5–6

| # | Câu hỏi | Vì sao cần | Plan | Quyết định |
|---|---|---|---|---|
| Q11 | Handoff sang nhân viên: sau bao lâu không ai nhận thì leo thang? Leo thang tới ai? Khách nhận câu dự phòng gì? | Cấu hình SLA handoff. | Notifications B2 | |
| Q12 | Kênh thông báo ngoài app ưu tiên: Telegram (đã có), Zalo OA, hay push notification trên staff mobile? | Thứ tự làm kênh ngoài app. | Notifications C3 | |
| Q13 | Có mua **gói thương mại Open-Meteo** không, hay so sánh thêm nhà cung cấp khác? | Bản free của Open-Meteo không cho dùng thương mại. | Live APIs B1 | |
| Q14 | Khách sạn có **đổi ngoại tệ tại quầy** không? Nếu có, ai cập nhật tỷ giá và bao lâu một lần? | Tỷ giá quầy nên là nguồn số 1. | Live APIs B3 | |
| Q15 | Có dùng tỷ giá niêm yết của ngân hàng (ví dụ endpoint XML của Vietcombank, không có tài liệu chính thức) không? | Nguồn thứ 2 trong chuỗi nguồn tỷ giá. | Live APIs | |

### 5.4 Câu hỏi mới phát sinh từ các quyết định trên

| # | Câu hỏi | Vì sao cần | Plan | Quyết định |
|---|---|---|---|---|
| Q18 | Danh sách trường **được ghi đè** của từng loại catalog ở mục 3.1 có đúng ý không? | Thiết kế bảng ghi đè và `resolveCatalog`. | RBAC B4 | |
| Q19 | Hội thoại hết hạn lưu (30 ngày) thì **ẩn danh** (giữ số liệu, xóa text và PII) hay **xóa hẳn**? Survey và audit service có theo cùng thời hạn không? | Cron dọn dữ liệu và báo cáo dài hạn. | Session A4 | |
| Q20 | Dự kiến **go-live khách sạn đầu tiên** khi nào? | Xếp hạn cho checklist go-live và Q4. | tất cả | |
| Q21 | Tablet đặt **cố định trong phòng** (khách sau dùng lại), hay mỗi khách một thiết bị? | Cách tách "yêu cầu của tôi" theo phiên hay theo lượt lưu trú. | Hotel/service B4 | **Đã chốt 2026-12-18:** cố định trong phòng. Tách dữ liệu khách theo **lượt lưu trú (`stayId`)**, không theo API key hay lifecycle chat. |
| Q22 | Đồng ý **bỏ khớp trigger ở tablet**, để backend quyết định mở form không? | Sửa lỗi "không?" mở form báo hỏng; mọi câu chat đi qua backend. | Hotel/service A1 | **Đã chốt 2026-12-18:** đồng ý. Backend là nơi duy nhất quyết định mở form; tablet chỉ mở theo CTA, quick service hoặc deep link. |
| Q23 | Có cho **mở lại** yêu cầu đã hoàn tất hoặc đã hủy không? Ai được mở? | Thiết kế workflow chuyển trạng thái. | Hotel/service C2 | |
| Q24 | Ai đánh dấu **khách trả phòng** để reset tablet (đóng lượt lưu trú): lễ tân bấm nút, hay chờ PMS? Có tự reset theo giờ checkout khi lễ tân quên không? | Thiết kế `stayId` cho tablet cố định trong phòng (Q21). | Hotel/service B4 | |

### 5.5 Câu hỏi từ review restaurant/food-order và VietQR

| # | Câu hỏi | Vì sao cần | Plan | Quyết định |
|---|---|---|---|---|
| Q25 | QR bàn: QR tĩnh ai quét cũng gọi được, **staff "mở bàn" rồi khách mới gọi được** (đề xuất), hay QR động mỗi lượt khách? | Chặn gọi món giả, tách bill giữa các nhóm khách cùng bàn. | Restaurant B6 | **Đã chốt 2026-12-18: T2** – khách quét QR tự mở phiên bàn, staff xác nhận order đầu tiên, các order sau vào thẳng bếp. Cấu hình được theo khách sạn. |
| Q26 | Đặt món giao lên phòng từ ngoài tablet: có cho khách tự nhập số phòng không? Đề xuất: cho nhập nhưng order chờ lễ tân xác nhận. | Chặn ghi order vào bill phòng khác. | Restaurant B1 | **Đã chốt 2026-12-18:** vẫn cho nhập số phòng. Khi go-live gần như mỗi phòng một tablet (phòng lấy từ key, không sửa được); phát sinh ngoài tablet thì staff đặt hộ bằng máy staff. Kiểm soát chặt khi go-live. |
| Q27 | Go-live dùng nguồn đối soát nào: SePay, Casso, API ngân hàng, hay chỉ xác nhận tay? Mỗi khách sạn tự đăng ký hay platform đăng ký chung? | Chọn cách xác thực webhook và parser cần làm trước. | Restaurant A3, A4 | **Đã chốt 2026-12-18: SePay** trước, mỗi khách sạn tự đăng ký tài khoản; code theo adapter provider; xác nhận tay luôn có. |
| Q28 | Có cho trả một phần bằng QR không? Chuyển thừa xử lý thế nào? Có cho sai lệch nhỏ không? | Quy tắc `amount_mismatch` và tolerance. | Restaurant A7, A13 | **Đã chốt 2026-12-18:** cho phép trả một phần, chuyển thừa và lệch nhỏ, nhưng phải lưu nguyên nội dung giao dịch và tạo cảnh báo để tra soát. |
| Q29 | Bill có cần **phí phục vụ** và **VAT** không? Giá menu đã gồm VAT chưa? Có cần hóa đơn điện tử giai đoạn đầu? | Cấu trúc bill và báo cáo doanh thu. | Restaurant C12 | **Đã chốt 2026-12-18:** có phí phục vụ và VAT, nhập trong settings của khách sạn. Hóa đơn điện tử để sau. |
| Q30 | Có hình thức **"tính vào phòng"** để trả khi checkout không? Trước khi có PMS, ai cộng vào folio? | Gắn bill phòng với `stayId` và checkout (Q24). | Restaurant B6 | **Đã chốt 2026-12-18: R1** – thanh toán `room_charge` tạo công nợ phòng theo `stayId`, lễ tân thu khi trả phòng, sau đẩy sang PMS. |

### 5.6 Câu hỏi từ review laundry

Chi tiết và đề xuất ở [laundry-review-plan.md](laundry-review-plan.md#câu-hỏi-cho-anhchị). Đã chốt ngày 2026-12-22; cách hiểu chi tiết từng quyết định ở [laundry-review-plan.md](laundry-review-plan.md#quyết-định-q31q39-2026-12-22).

| # | Câu hỏi | Quyết định |
|---|---|---|
| Q31 | Tính tiền theo từng món hay có cả theo kg? | Hỗ trợ cả hai cách: theo món và theo kg. Mặc định theo món. |
| Q32 | Staff kiểm đồ thấy khác khai báo thì khách có phải xác nhận lại giá không? | Chênh lệch nằm trong phạm vi khách đã đồng ý lúc đặt thì hệ thống tự cập nhật và báo khách. Vượt phạm vi thì khách phải xác nhận lại. |
| Q33 | Giặt nhanh tính thế nào (phụ phí %, giá riêng, dịch vụ riêng), trả trong bao lâu? | Giặt nhanh tính phụ phí trên giá thường, mặc định +50%, trả trong 4–6 giờ. Cấu hình được. |
| Q34 | Có khung giờ lấy/trả và giờ chốt nhận đồ không? | Có giờ chốt nhận đồ và khung giờ, cấu hình theo khách sạn và theo loại dịch vụ. |
| Q35 | Trước khi có PMS thu tiền lúc nào? Có làm sổ thanh toán chung (ledger) cho các mini-app để đổ vào folio PMS không? | Làm sổ giao dịch dịch vụ dùng chung. Thu tiền khi trả đồ hoặc ghi vào phòng để thu lúc checkout (đẩy vào folio khi có PMS). |
| Q36 | Laundry có phí phục vụ/VAT không, chung hay riêng cấu hình với nhà hàng? | Dùng chung bộ tính phí/thuế, cấu hình riêng cho từng dịch vụ. |
| Q37 | Bỏ dịch vụ "Giặt là" trong Service Registry, chỉ giữ mini-app? | Giữ Giặt là trong Service Registry nhưng mở thẳng mini-app. Chỉ một quy trình nghiệp vụ. |
| Q38 | Có ghi tình trạng/ảnh đồ lúc nhận và quy trình bồi thường hư hỏng/thất lạc không? | Có: ghi tình trạng đồ, ảnh, biên bản sự cố và quy trình bồi thường. |
| Q39 | Khách không lưu trú có dùng giặt là không? | Hệ thống hỗ trợ khách ngoài, bật/tắt theo khách sạn, mặc định tắt. |

### 5.7 Để sau (không chặn việc sửa)

| # | Câu hỏi | Plan |
|---|---|---|
| Q16 | Có đánh giá giọng TTS tiếng Việt khác ngoài Piper không? Quyết định sau khi nghe thử bộ câu mẫu. | STT/TTS |
| Q17 | Có cần 2FA cho `platform:manage` và `hotel_admin` không? | RBAC Gđ3 |

## 6. Docs cũ đã đối chiếu với code trong đợt này

Các doc dưới đây đã được sửa các chỗ lỗi thời và thêm mục **"Hạn chế đã biết"** trỏ tới plan tương ứng:
- `system-overview.md`, `current-capabilities-and-roadmap.md`, `feature-map.md`, `README.md`;
- `stt-offline.md`, `stt-provider-selection.md`, `tts-language.md`, `tts-multilingual-voices.md`;
- `live-apis.md`, `scenario-flow.md`, `internal-rag.md`;
- `service-registry-spec.md`, `service-registry-usage.md`, `service-and-status-catalog.md`;
- `human-in-the-loop.md`, `human-in-the-loop-websocket.md`, `lifecycle-survey.md`;
- `notification-rules-and-service-assignment.md`, `service-notifications-telegram.md`;
- `identity-rbac-abac.md`, `api-key-actors-and-scopes.md`;
- `food-order-module.md`, `vietqr-payment.md`.

Nguyên tắc khi sửa:
- Mô tả **đúng hành vi hiện tại của code**. Tính năng chưa chạy đúng thì không ghi là "đã có".
- Hành vi mong muốn sau khi sửa nằm trong plan, không ghi vào doc mô tả hiện trạng.
- Khi code đã được sửa theo plan, cập nhật lại doc gốc và xóa dòng tương ứng trong "Hạn chế đã biết".
