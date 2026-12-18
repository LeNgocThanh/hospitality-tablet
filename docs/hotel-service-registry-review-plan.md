# Hotel và Service Registry – Kết quả review code và kế hoạch sửa

Trạng thái: **đã review, chưa code**.

Phạm vi:
- `libs/hotel/src/hotel.service.ts` (2.387 dòng), gồm:
  - hotel và settings;
  - service registry;
  - service submissions, audit, assignment, handover;
  - seed catalog.
- Các entity `service_registries`, `service_submissions`, `service_submission_events`, `hotels`, cùng 4 catalog.
- Route admin `/v1/admin/hotels/:slug/services*`, `service-submissions*`, `settings`.
- Route của tablet `/v1/hotel/services*`, `service-submissions*`.
- Route của staff `/v1/staff/me/service-submissions/*` và `/v1/staff/service-submissions/*`.
- Cách khớp trigger dịch vụ ở orchestrator **và ở tablet** (`hospitality-tablet/src/App.tsx`).

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt: [review-summary-and-decisions.md](review-summary-and-decisions.md).

Ký hiệu: ✅ = đã kiểm chứng bằng chạy thử hoặc đọc code.

Bối cảnh đã chốt:
- Q1: chưa có dữ liệu thật, được đổi schema và reset DB dev.
- Q3: catalog theo mô hình default của platform + bản ghi đè của khách sạn.
- **Q21: tablet đặt cố định trong phòng**, khách sau dùng lại tablet của khách trước.
- **Q22: đồng ý bỏ khớp trigger ở tablet**, backend là nơi duy nhất quyết định mở form.

## A. Khớp trigger dịch vụ – ảnh hưởng trực tiếp tới khách

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | ✅ **Tablet tự khớp trigger dịch vụ ở phía client, trước khi gửi câu lên backend** (`openMatchingService`). Cách so khớp: chuỗi con sau khi bỏ dấu, **và thêm một bản đã xóa hết dấu cách**. Ví dụ:<br>• trigger mặc định `hỏng` của dịch vụ bảo trì khớp "khô**ng**" (`khong` chứa `hong`);<br>• "Phòng có wifi **không**?" mở **form báo hỏng**, câu hỏi không bao giờ tới bot và không được ghi vào hội thoại.<br>Với voice, backend đã trả lời xong (tốn LLM) nhưng tablet bỏ câu trả lời và mở form. Tablet còn dùng `serviceKey` làm trigger, chỉ so `routingPriorities.service` với `rag`, bỏ qua mini-app, live API và scenario. | `hospitality-tablet/src/App.tsx` `matchesServiceTrigger`, `openMatchingService`, `handleSubmit`, `handleMicClick` | Rất cao |
| A2 | ✅ Backend dùng cùng kiểu chuỗi con (`_matchedKeywords`). Đã chạy thử:<br>• `hỏng` khớp mọi câu có "không": "Phòng có wifi không?", "Khách sạn có hồ bơi không ạ";<br>• `spa` khớp "parking **spa**ce";<br>• `xe` khớp "**xe**m".<br>Hiện lỗi này được [orchestrator A1](llm-orchestrator-review-plan.md) che đi (không có mini-app ứng viên thì không xét service). **Sửa orchestrator A1 mà chưa sửa bộ so khớp thì gần như mọi câu hỏi có/không sẽ mở form bảo trì.** | `orchestrator.service.ts` `_matchedKeywords` | Rất cao |
| A3 | ✅ Trigger tiếng Trung, Nhật hoặc Hàn sau normalize thành **chuỗi rỗng**, và `text.includes('')` luôn đúng. Thêm một trigger `洗衣` hay `세탁` cho service hoặc mini-app thì nó khớp **mọi tin nhắn**. | `_matchedKeywords`, `_normalizeRouteKeyword` | Cao (khi bật zh/ja/ko) |
| A4 | Ý nghĩa `priority` của service ngược nhau: admin liệt kê theo `priority DESC` (số lớn lên đầu), còn routing ở backend và tablet chọn **số nhỏ thắng** (`ASC`). Service đứng đầu danh sách admin lại thua khi hòa trigger. | `listServices`, `_matchActionRoute`, tablet | Trung bình |
| A5 | Bộ trigger mặc định trong catalog có nhiều từ ngắn hoặc dễ trùng: `hỏng`, `spa`, `tour`, `trip`, `xe`. Cần duyệt lại khi đã có bộ so khớp theo từ. | `defaultServiceCatalogs` | Trung bình |

## B. Bảo mật và rò dữ liệu

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| B1 | ✅ `GET /v1/hotel/services` và `/services/:serviceKey` (API key của tablet) trả **mọi service, kể cả service đang tắt**. Response kèm toàn bộ `metadata`: playbook/SOP nội bộ, SLA, cấu hình nội bộ, `endpoint`. | `voice-chat.controller.ts` 192–205, `listServices` | Cao |
| B2 | ✅ **Submit không kiểm tra service có bật hay không**, và **không kiểm tra scope `service:submit`**. Key `readonly` hay `staff_device` cũng submit được. Service đã tắt vẫn nhận yêu cầu nếu biết `serviceKey`. | `submitHotelService` | Cao |
| B3 | ✅ **Payload không được validate theo `formSchema`**: không kiểm tra field bắt buộc, kiểu dữ liệu, độ dài, hay key lạ. Payload tự do được lưu, đưa vào notification, Telegram, log hội thoại và hiển thị cho staff. | `submitHotelService`, `createServiceSubmission` | Cao |
| B4 | ✅ "Yêu cầu của tôi" (`my-active`, `my-recent`) lấy theo `sourceApiKeyId` **hoặc** `sessionId`. Tablet đặt cố định trong phòng, nên **khách sau thấy yêu cầu (kèm tên, số điện thoại, ghi chú) của khách trước** trong 2 ngày gần nhất. Hủy yêu cầu cũng chỉ kiểm tra API key, không kiểm tra session. | `listActive/RecentServiceSubmissionsForSource`, `cancelOwnServiceSubmission` | Cao |
| B5 | Staff có `service:status:update` hoặc `service:assign` đổi được trạng thái và gán việc **mọi service trong khách sạn**, không bị giới hạn theo bộ phận. Ví dụ buồng phòng sửa được yêu cầu spa hay nhà hàng. Inbox có lọc theo bộ phận, còn thao tác ghi thì không. | `staff.controller.ts` `me/service-submissions/:id/*` | Trung bình |
| B6 | Gán việc nhận `assignedUserId` và `assignedUserName` **do client gửi lên**: không kiểm tra user có thuộc khách sạn hoặc bộ phận hay không, và tên người xử lý giả được. Vẫn gán được cho yêu cầu đã kết thúc (chỉ handover chặn). | `assignServiceSubmission`, `bulkAssign…` | Trung bình |
| B7 | `conversationId` lấy từ body mà không kiểm tra thuộc khách sạn hoặc session nào. | `submitHotelService` | Thấp |

## C. Tính đúng của dữ liệu và SLA

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| C1 | ✅ **Sai múi giờ giờ phục vụ.** Code ghép `new Date('YYYY-MM-DDTHH:mm:00')` không kèm múi giờ, nên chuỗi được hiểu theo múi giờ của server (container là UTC). Đã chạy thử: khách đặt 19:00 thì hệ thống hiểu là **02:00 sáng hôm sau** giờ Việt Nam. Ngày mặc định lấy từ `toISOString()` (ngày UTC), nên sai ngày khi gần nửa đêm. Hậu quả lan sang: cảnh báo SLA "sắp tới hoặc quá giờ phục vụ" lệch 7 tiếng, escalation `service_due`/`service_overdue`, danh sách "đang thực hiện" của khách. Báo cáo theo ngày cũng gom theo UTC. Không dùng `settings.timezone` của khách sạn. | `_parseSubmissionServiceTime`, `_reportPeriodKey`, `_staffSlaForSubmission` | Cao |
| C2 | **Không kiểm soát chuyển trạng thái**: chuyển được từ trạng thái bất kỳ sang bất kỳ (`completed` → `submitted`, `cancelled` → `processing`). `statusWorkflowKey` được lưu nhưng không dùng. Danh sách trạng thái bị ghi cứng trong code, không theo `status_catalogs`. | `updateServiceSubmissionStatus`, staff/admin controller | Cao |
| C3 | ✅ **Xóa service là xóa luôn toàn bộ submission và audit** (`onDelete: 'CASCADE'`, xóa cứng). Mất lịch sử vận hành và số liệu báo cáo. | `deleteService`, entity `ServiceSubmission` | Cao |
| C4 | Danh sách "đang thực hiện" của khách ẩn yêu cầu **đã qua giờ phục vụ** dù vẫn đang `processing`, vì `activeListGraceMin` mặc định là 0. Kết hợp với C1 thì ẩn sai giờ. | `_isSubmissionStillRelevant` | Trung bình |
| C5 | Submit không chống gửi trùng: bấm 2 lần hoặc mạng chập chờn thì tạo 2 yêu cầu. Tạo submission, ghi event và log hội thoại không nằm trong transaction. | `submitHotelService` | Trung bình |
| C6 | Đổi trạng thái hoặc gán việc là đọc–sửa–ghi không khóa: 2 nhân viên thao tác cùng lúc thì mất cập nhật của một người (ghi chú nội bộ bị ghi đè). | service | Trung bình |
| C7 | `createServiceSubmission` được gọi không kèm `service`, nên `_extractGuestNote` chỉ tìm theo key dự phòng. Ghi chú của khách không được chép vào `internalNote` ("Khách đặt: …") khi form dùng key khác. | `createServiceSubmission` | Thấp |
| C8 | `updateService` cho đổi `serviceKey` mà không kiểm tra trùng. DB không có unique `(hotelId, serviceKey)`, chỉ kiểm tra bằng code lúc tạo. | `updateService`, entity | Trung bình |
| C9 | `formSchema` không được validate cấu trúc: trùng `key`, `type` tự do, thiếu `@ValidateNested`. Field `endpoint` được lưu nhưng **không code nào dùng**. | `ServiceRegistryDto`, `ServiceFieldDto` | Thấp |

## D. Cấu hình khách sạn và seed catalog

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| D1 | ✅ **Seed catalog chạy ở mọi lần đọc catalog**, gồm `listMiniAppCatalogs()` được orchestrator gọi trên **mỗi tin nhắn chat**. Mỗi lần chạy khoảng 80 câu query: 4 lệnh count, 62 lần tìm status, khoảng 12 lần **ghi** mini-app. Hậu quả:<br>• chậm, và tranh chấp ghi khi nhiều request đồng thời;<br>• **ghi đè chỉnh sửa của admin** mỗi lần: permissions, `requiredScopes` của các mini-app mặc định, nhãn và nhóm của trạng thái `maintenance_ticket`;<br>• xóa mini-app mặc định (laundry, transport…) thì **tự tạo lại**;<br>• xóa sạch `intentKeys` hay `terminalStatuses` thì bị điền lại default;<br>• food-order bị ép `url = http://localhost:5175` khi route là `/food-order`, và `allowedOrigins` mặc định là localhost. | `ensureDefaultCatalogs`, `list*Catalogs`, `_mergeMiniAppCatalogV2Defaults` | Cao |
| D2 | ✅ **Lưu settings bị mất key một cách im lặng.** `PATCH /admin/hotels/:slug/settings` dùng `UpdateSettingsDto` với `whitelist: true`, nên mọi key không khai báo trong DTO bị bỏ khi lưu (đã chạy thử với ValidationPipe). Các key code đang đọc nhưng **không lưu được qua API này**: `routingPriorities`, `signage`, `liveApis`, `latitude`/`longitude`, `city`, `weatherNote`, `surveyLowScoreNotificationsEnabled`, `restaurantMealPeriods`, `exchangeRates`. Admin chỉnh `routingPriorities` trên `/hotels/[slug]` sẽ không có tác dụng. Các object lồng (`restaurant`, `serviceNotifications`…) thì không được validate gì. | `UpdateSettingsDto`, `updateSettings` | Cao |
| D3 | `hotel.settings` là jsonb tự do chứa lẫn cấu hình, secret (VietQR, Telegram) và dữ liệu vận hành. Không có schema, version hay audit thay đổi. Xem thêm [session-analytics A1](session-analytics-review-plan.md) và [RBAC B6](rbac-identity-auth-review-plan.md). | `Hotel.settings` | Cao (thiết kế) |
| D4 | `ensureHotelDepartments`: khách sạn xóa hết bộ phận thì bộ phận mặc định được tạo lại. `replaceHotelDepartments` xóa rồi mới tạo lại, không dùng transaction (giống live APIs). | service | Trung bình |
| D5 | `hotel.supportedLangs` (mặc định `vi,en`) chỉ được trả cho tablet, không chỉnh được qua API, và không được dùng để giới hạn ngôn ngữ của bot, STT hay TTS. Đây là chỗ hợp lý để làm "bật ngôn ngữ theo cấu hình" (cùng hướng với `VOICE_ENABLED_LANGS` trong [stt-tts plan](stt-tts-review-plan.md)). | entity, platform-hotel controller | Trung bình |
| D6 | Slug khách sạn không được validate định dạng. Slug được dùng làm `hotelId` ở mọi bảng, nên không bao giờ được đổi. Hiện API không cho đổi slug (đúng), nhưng chưa có ràng buộc ghi rõ ở DB/DTO. | `PlatformHotelDto` | Thấp |

## E. Hiệu năng và cấu trúc

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| E1 | `listServiceSubmissions` (admin) trả **toàn bộ** submission của khách sạn kèm relation, không phân trang. | service | Trung bình |
| E2 | Staff inbox lấy `limit` dòng rồi mới lọc bộ phận **trong bộ nhớ**, nên bộ phận ít việc có thể không thấy việc của mình (giống Internal RAG C3). | `listStaffServiceInbox` | Trung bình |
| E3 | `listServices` bị gọi lại trên mỗi request của tablet và mỗi tin nhắn chat, không cache. Tìm service theo key bằng cách load hết rồi `find` trong bộ nhớ. | controller, orchestrator | Thấp |
| E4 | `hotel.service.ts` hơn 2.300 dòng, gộp 6 nhóm việc: hotel, settings, live API, catalog, service registry, submission, report, API key. Test hiện có (17 test, pass ✅) chủ yếu cho API key, chưa có test cho submission, SLA hay chuyển trạng thái. | | Trung bình |
| E5 | Text hệ thống ghi cứng tiếng Việt: "Gửi form dịch vụ", "Đã gửi yêu cầu dịch vụ", "Khách đặt", nhãn trạng thái. Text log hội thoại dùng `preferredLang ?? 'vi'`. Riêng ghi chú nội bộ cho staff thì chấp nhận được. | controller, service | Thấp |

## Kế hoạch sửa

### Giai đoạn 0 – Gộp vào đợt bảo mật và an toàn chung

1. **A1 + A2 + A3 – một bộ so khớp duy nhất, chạy ở backend.**
   - **Đã chốt (Q22):** bỏ việc khớp trigger ở tablet. Xóa `openMatchingService`/`matchesServiceTrigger` khỏi luồng gửi text và voice.
   - Tablet gửi mọi câu lên backend, rồi mở form khi response có CTA `service://…`. Quick service và deep link vẫn mở trực tiếp như cũ.
   - Ở chế độ `hybrid_forms_auto`, backend trả CTA kèm cờ `autoOpen` để tablet mở form ngay, thay cho việc tablet tự khớp.
   - Mọi câu của khách, kể cả câu dẫn tới mở form, đều được ghi vào hội thoại.
   - Backend dùng bộ normalize và so khớp **theo token** dùng chung (cùng bộ với scenario A1 và orchestrator A2):
     - không so chuỗi con, không ghép liền chữ;
     - keyword rỗng sau normalize thì bỏ qua;
     - CJK so theo ký tự gốc;
     - có tùy chọn `exact` cho từ mà bỏ dấu sẽ đổi nghĩa.
   - **Phải làm cùng lúc với orchestrator A1**, không làm A1 trước.
   - Bảng test định tuyến vi/en bắt buộc có các câu "… không?", "parking space", "xem thực đơn"…
2. **B1, B2, B3 – route của tablet:**
   - Chỉ trả service `enabled`, qua DTO public (tên, mô tả, form, CTA). Không trả `metadata` nội bộ hay `endpoint`.
   - Submit kiểm tra `enabled` và scope `service:submit`.
   - Validate payload theo `formSchema`: bắt buộc, kiểu (text, number, date, time, select theo `options`), độ dài tối đa, bỏ key lạ, giới hạn tổng kích thước.
3. **B4 – yêu cầu của khách theo lượt lưu trú.** Đã chốt Q21: tablet cố định trong phòng.
   - Không dùng lifecycle chat để tách khách. Lifecycle đóng sau khoảng 10 phút không tương tác, quá ngắn, khách sẽ mất danh sách yêu cầu của chính mình.
   - Không dùng API key để tách khách, vì API key gắn với phòng chứ không với khách.
   - Thêm khái niệm **lượt lưu trú (`stayId`)** gắn với tablet/phòng:
     - bảng `room_stays(id, hotelId, apiKeyId, roomNumber, startedAt, endedAt, source)`;
     - lượt đang mở là lượt có `endedAt` rỗng.
   - Lúc submit, lưu `stayId` hiện tại vào submission (và vào lifecycle, đơn mini-app). "Yêu cầu của tôi", hủy yêu cầu và activity feed chỉ lấy theo `stayId` hiện tại.
   - **Kết thúc lượt lưu trú** (khách trả phòng):
     - đóng `stayId`, mở lượt mới cho tablet;
     - đóng lifecycle và xóa session memory đang mở;
     - tablet về màn hình chào.
     - Yêu cầu còn mở của lượt cũ vẫn hiện cho staff, nhưng không hiện trên tablet nữa.
   - Ai kết thúc lượt lưu trú: chờ Q24. Đề xuất: nút "Khách trả phòng" ở staff app/admin theo phòng, sau này PMS tự gọi khi checkout.
   - Chưa kết thúc lượt mà tablet không có tương tác quá X giờ (cấu hình, mặc định 24 giờ): chỉ cảnh báo cho lễ tân, **không tự reset**, để tránh mất dữ liệu của khách đang ở.
4. **C3 – không xóa cứng service đã có submission:** đổi sang `archived` (ẩn khỏi tablet và routing, giữ lịch sử), và bỏ `CASCADE` ở `service_submissions`.
5. **D2 – settings:**
   - Đổi sang DTO đầy đủ, có `@ValidateNested` cho từng nhóm. Hoặc tách endpoint theo nhóm (`/settings/routing`, `/settings/signage`, …).
   - Thêm các key đang bị mất: `routingPriorities`, `signage`, `latitude/longitude`, `city`, …
   - Secret tách ra khỏi settings (làm cùng đợt secret chung).

### Giai đoạn 1 – Đúng dữ liệu, đúng giờ, đúng quy trình

1. **C1 – múi giờ:**
   - Mọi phép tính giờ phục vụ dùng `settings.timezone` của khách sạn (mặc định `Asia/Ho_Chi_Minh`), qua một helper chung (ví dụ `date-fns-tz` hoặc `Intl`).
   - Lưu thêm `serviceAt` (timestamptz) lúc submit để SLA, escalation và báo cáo không phải parse lại payload.
   - Báo cáo theo ngày gom theo múi giờ khách sạn.
2. **C2 – chuyển trạng thái theo workflow:** dùng `statusWorkflowKey` + `status_catalogs` (kèm bản ghi đè của khách sạn theo Q3) để định nghĩa trạng thái và các bước chuyển hợp lệ. Chuyển không hợp lệ trả 400. Trạng thái kết thúc không mở lại, trừ quyền đặc biệt có ghi lý do.
3. **B5, B6 – phạm vi khi thao tác:**
   - Staff chỉ đổi trạng thái hoặc gán việc cho service thuộc bộ phận mình, trừ `all` hoặc có quyền quản lý.
   - `assignedUserId` phải là thành viên đang hoạt động của khách sạn và bộ phận đích. `assignedUserName` lấy từ DB, không nhận từ client.
   - Không gán việc cho yêu cầu đã kết thúc.
4. **C5, C6:**
   - Submit nhận `idempotencyKey` do tablet sinh, không tạo trùng trong N phút.
   - Tạo submission và event trong cùng transaction.
   - Đổi trạng thái hoặc gán việc dùng `UPDATE … WHERE status = :previous` hoặc version column. Ghi chú nội bộ chuyển sang bảng event, không nối chuỗi trên 1 cột.
5. **C4, C7, C8, C9:**
   - Danh sách "đang thực hiện" dựa vào trạng thái, không ẩn theo giờ.
   - Truyền `service` khi tạo submission.
   - Thêm unique `(hotelId, serviceKey)`.
   - Validate `formSchema`. Bỏ `endpoint`, hoặc thiết kế lại sau.
6. **A4, A5:**
   - Thống nhất **số nhỏ = ưu tiên cao** ở mọi nơi (admin, routing, tablet). Đổi thứ tự trong `listServices` và màn admin.
   - Duyệt lại trigger mặc định vi/en, bỏ các từ đơn quá ngắn.

### Giai đoạn 2 – Catalog theo mô hình ghi đè (Q3) và dọn seed

1. **D1 – seed:**
   - Chuyển `ensureDefaultCatalogs` thành **seed/migration chạy một lần** (script hoặc migration TypeORM), không chạy trong đường đọc.
   - Bỏ ép URL localhost. URL và `allowedOrigins` của mini-app lấy từ env hoặc cấu hình theo môi trường.
   - Không tự tạo lại bản ghi admin đã xóa (dùng cờ `disabled`/`archived` thay cho xóa).
2. **Q3 – ghi đè theo khách sạn:**
   - Thêm `hotel_status_overrides` và `hotel_mini_app_overrides`.
   - Chuyển `hotel_departments` sang ghi đè.
   - Viết `resolveCatalog(hotelId, type)` có cache.
   - Danh sách trường được ghi đè: chờ Q18 (xem [file tổng hợp](review-summary-and-decisions.md) mục 3.1).
3. **D4:** thay toàn bộ danh sách trong transaction, upsert theo key. Không tự tạo lại bộ phận khi khách sạn đã chủ động bỏ.
4. **D5:** `supportedLangs` chỉnh được trên Platform/Admin. Bot, STT, TTS và tablet chỉ bật ngôn ngữ nằm trong `supportedLangs ∩ VOICE_ENABLED_LANGS`. Thứ tự ưu tiên: vi, en → zh, ja → ko, fr, de.
5. **D6:** validate slug (`^[a-z0-9-]{3,64}$`), không cho đổi.

### Giai đoạn 3 – Hiệu năng và cấu trúc

1. E1, E2: phân trang các danh sách submission. Lọc bộ phận bằng SQL (bộ phận lưu ở cột hoặc jsonb có index).
2. E3: cache ngắn hạn cho services và catalog đã resolve của từng khách sạn, xóa cache khi admin sửa.
3. E4: tách `hotel.service.ts` thành `HotelSettingsService`, `ServiceRegistryService`, `ServiceSubmissionService` (status, assignment, SLA), `CatalogService`, `ApiKeyService`. Thêm test cho chuyển trạng thái, SLA theo múi giờ, validate payload, phạm vi bộ phận.
4. E5: text log hội thoại theo ngôn ngữ của phiên (vi/en trước).

## Câu hỏi cho anh/chị

1. **Q21 – đã chốt:** tablet đặt cố định trong phòng. Cách làm: tách theo lượt lưu trú, xem B4.
2. **Q22 – đã chốt:** bỏ khớp trigger ở tablet, xem A1.
4. **Q24:** Ai đánh dấu **khách trả phòng** để reset tablet: lễ tân bấm nút trên staff app/admin, hay chờ tích hợp PMS? Trước khi có PMS, có cần tự động reset theo giờ checkout (ví dụ 12:00) khi lễ tân quên không?
3. **Q23:** Có cần cho **mở lại** yêu cầu đã hoàn tất hoặc đã hủy không? Nếu có thì ai được mở lại (C2)?

## Liên quan

- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): A1 phải sửa cùng lúc với A1 và A2 của plan này; A2 bộ normalize chung.
- [scenario-review-plan.md](scenario-review-plan.md): A1 so khớp theo token dùng chung.
- [rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md): B3 rò dữ liệu `service-audit`, B4 catalog, B6 secret trong settings.
- [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md): C2 cron escalation dùng giờ phục vụ, nên C1 phải sửa trước.
- [session-analytics-review-plan.md](session-analytics-review-plan.md): lifecycle dùng cho B4.
- [restaurant-vietqr-review-plan.md](restaurant-vietqr-review-plan.md): bill phòng và quyền xem order của khách cũng dùng `stayId` (B4); helper múi giờ C1 dùng cho menu và promotion.
- Doc tính năng: `service-registry-spec.md`, `service-registry-usage.md`, `service-and-status-catalog.md` (đã thêm "Hạn chế đã biết").
