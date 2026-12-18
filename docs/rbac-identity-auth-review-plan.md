# RBAC / Identity / Auth – Kết quả review code và kế hoạch sửa

Trạng thái: **đã review, chưa code**.

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt (đánh số Q1–Q30): [review-summary-and-decisions.md](review-summary-and-decisions.md).

Phạm vi:
- `apps/gateway/src/auth/*`:
  - `ApiKeyGuard` global, `JwtAuthGuard`;
  - `jwt.strategy.ts`, `api-key.strategy.ts`;
  - env admin login, `generateApiKey`.
- `apps/gateway/src/identity/*`:
  - `identity.service.ts` (login, refresh, `buildUserActor`, user/membership/role);
  - `permission.guard.ts`, các controller identity và platform.
- API key trong `libs/hotel/src/hotel.service.ts`:
  - tạo, lưu, `validateApiKey`;
  - scope mặc định theo loại key.
- Rà guard của **toàn bộ controller** (bằng script quét decorator). Có kiểm tra tay các route `/v1/admin/*` theo id.

Ký hiệu: ✅ = đã kiểm chứng trên code hoặc chạy thử.

Đây là **gốc** của nhiều lỗ hổng cross-hotel đã ghi ở các plan khác:
- [RAG](rag-review-plan.md): IDOR documentId, `extractHotelIds`;
- [Scenario](scenario-review-plan.md): IDOR `:id`;
- [LLM/orchestrator D1](llm-orchestrator-review-plan.md): `dto.hotelId`;
- [session-analytics A3](session-analytics-review-plan.md);
- [notifications A1](notifications-hitl-review-plan.md).

Sửa mô hình quyền ở đây trước thì các plan kia mới sửa gọn được.

## Mô hình hiện tại (tóm tắt)

- **Hai cơ chế auth song song:**
  - `X-API-Key` cho tablet, staff device và integration, gắn với 1 hotel và có `scopes`;
  - JWT cho người dùng (admin, staff app).
- `ApiKeyGuard` là guard global, **bỏ qua** các prefix:
  - `/v1/admin`, `/v1/platform`, `/v1/rag`, `/v1/internal-rag`;
  - `/v1/auth`, `/v1/staff/me`, `/v1/notifications`.
  
  Với các prefix này, mỗi controller phải tự gắn `JwtAuthGuard`. Kết quả quét: **hiện mọi route dưới các prefix này đều đã có JwtAuthGuard** (ở mức class hoặc method), trừ các route `@Public` là login, refresh và ping. ✅
- **Hai loại "admin":**
  - env admin: username và password lấy từ env, token mang `type: 'env_admin'`, quyền toàn platform;
  - user có `platform:manage` (do `metadata.platformPermissions` cấp).
- **Actor của user** được build khi login hoặc refresh rồi nhét vào JWT 30 phút. Actor gồm:
  - `permissions` (mảng phẳng);
  - `hotelIds`;
  - `departments` theo hotel.
- `PermissionGuard` làm 2 việc:
  1. Kiểm tra hotel trong request thuộc `hotelIds`. Hotel lấy từ `params.slug`, query `hotelId/hotelSlug` và body.
  2. Kiểm tra permission có trong **mảng phẳng**.

## A. Lỗi mô hình quyền (gốc của lỗ hổng cross-hotel)

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | ✅ **Quyền bị gộp phẳng qua mọi hotel.** `buildUserActor` hợp quyền của *tất cả* membership thành một mảng, còn `PermissionGuard` và `assertHotelPermission` chỉ kiểm tra "có quyền X" và "có thuộc hotel Y" một cách **riêng rẽ**. Ví dụ: user là `hotel_admin` ở hotel A và `housekeeping_staff` ở hotel B thì có **toàn quyền admin ở B**: tạo user, đổi API key, sửa settings, xóa knowledge… | `identity.service.ts` `buildUserActor`, `assertHotelPermission`; `permission.guard.ts` | Rất cao |
| A2 | ✅ Tìm role theo `roleKey` mà **không lọc `hotelId`** của role. Hotel A tạo role riêng `supervisor` có nhiều quyền thì user mang `supervisor` ở hotel B (vốn là role khác) cũng nhận quyền của role ở A. `assertAssignable` dính cùng lỗi. | `buildUserActor`, `assertAssignable` | Cao |
| A3 | ✅ `PermissionGuard` **cho qua khi không tìm thấy hotel trong request**. Mọi route không có `:slug` đều không bị kiểm tra phạm vi hotel, xem B1–B4. `extractHotelIds` còn bỏ qua `hotelIds` dạng chuỗi. | `permission.guard.ts` | Cao |
| A4 | ✅ Route không gắn `@RequirePermissions` thì **mọi JWT hợp lệ đều qua**. Hiện các route này chỉ đọc thông tin của chính mình (`/admin/me`, `/auth/*`) hoặc `/admin/monitor/*` (system, GPU, latency). Monitor thì nhân viên buồng phòng cũng xem được. Nên đổi sang mặc định **deny**. | `PermissionGuard.canActivate` | Trung bình |
| A5 | Quyền nằm trong JWT 30 phút, không đối chiếu DB. Thu hồi membership, khóa user hoặc đổi role thì user vẫn giữ quyền cũ tới khi token hết hạn. `tokenVersion` có trong token nhưng **không ai kiểm tra**. ✅ | `jwt.strategy.ts` | Trung bình |
| A6 | Index unique `(hotelId, roleKey)` với `hotelId` nullable: Postgres coi các NULL là khác nhau nên **role global có thể bị trùng key**, và kết quả `find` phụ thuộc thứ tự bản ghi. | entity role | Thấp |

## B. IDOR và rò dữ liệu khác hotel ở route `/v1/admin`

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| B1 | ✅ `PUT/DELETE /v1/admin/api-keys/:id` chỉ cần `api_key:manage`, rồi `updateApiKey`/`revokeApiKey` tìm theo `id` **không kèm hotel**. Hotel admin A có thể: **thu hồi key của hotel B** (tablet B ngừng hoạt động); **đổi scope** key của B; đổi `type` thành `integration` để có thêm quyền `*:payment:update`. Phải biết id (UUID) mới làm được, nhưng đây vẫn là lỗ hổng. | `admin.controller.ts` ~1165–1182, `hotel.service.ts` `updateApiKey/revokeApiKey` | Cao |
| B2 | ✅ Webhook theo id: `rotate-secret` và `deliveries` không kiểm tra hotel. Rotate được secret webhook của hotel khác thì **nhận secret mới** và giả mạo được chữ ký. `delete` truyền `req.user.hotelId`, nhưng JWT user không có field này (chỉ có `hotelIds`). Hậu quả: hoặc xóa theo id bất kể hotel, hoặc không xóa được gì, tùy TypeORM xử lý `undefined` trong where. | `admin.controller.ts` ~1412–1430, `webhook.service.ts` | Cao |
| B3 | ✅ `GET /v1/admin/service-audit` và `/service-submissions/meta` với `hotelSlug` để trống thì truy vấn **mọi hotel**. Chỉ cần `service:read`, mà role lễ tân và buồng phòng đều có quyền này. | `admin.controller.ts` ~611–645, `hotel.service.ts` `getServiceSubmissionFilters` | Cao |
| B4 | ✅ Catalog **dùng chung toàn platform** (service, status, department và mini-app catalog, không có `hotelId`) được sửa và xóa qua `/v1/admin/*-catalogs` với quyền `catalog:manage`, mà **role `hotel_admin` có quyền này**. Một hotel admin sửa hoặc xóa được catalog của mọi khách sạn. Mini-app catalog còn sinh ra danh sách permission (`extractMiniAppPermissions`). | `admin.controller.ts` ~432–545, seed role | Cao |
| B5 | `createHotelUser`: nếu username, email hoặc phone **trùng user đã có** thì gắn luôn user đó vào hotel, không cần mật khẩu và không cần user đồng ý, rồi trả `safeUser`. Hotel admin dò được email, phone và tên của user ở hotel khác (lộ PII, liệt kê tài khoản). | `identity.service.ts` `createHotelUser` | Trung bình |
| B6 | `PATCH /hotels/:slug/settings` nhận nguyên object settings, trong đó có secret. Hotel admin ghi được, và GET hotel trả lại toàn bộ settings kèm secret (cùng nguyên nhân với [session-analytics A1](session-analytics-review-plan.md)). | `updateSettings`, `getHotel` | Trung bình |

## C. Xác thực, token, secret

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| C1 | ✅ Giá trị mặc định nguy hiểm: `JWT_SECRET='change-me-in-production'`, `ADMIN_PASSWORD='change-me'`, `ADMIN_USERNAME='admin'`. App vẫn khởi động khi thiếu env. Đã kiểm tra `.env.prod`: có secret đủ dài (không in giá trị). `.env` dev thì không có `JWT_SECRET` đủ mạnh. Cần **chặn khởi động khi production mà secret yếu hoặc mặc định**. | `libs/shared/src/config/ai.config.ts` | Cao |
| C2 | ✅ Token nào có `role === 'admin'` thì thành **platform admin** (`hotelIds ['*']`). Hiện chỉ env admin ký ra claim này. Nhưng **cùng một secret** ký: token user, token env admin và token mini-app (`typ: mini_app_session`). Lộ secret hoặc sai sót sau này là leo thang toàn quyền. Cần tách theo `aud`/`typ` và kiểm tra nghiêm ở mỗi strategy. | `jwt.strategy.ts`, `api-key.strategy.ts` | Trung bình |
| C3 | ✅ **API key lưu plaintext** trong DB. `listApiKeys` trả cả trường `key`, nên ai có `api_key:manage` cũng xem lại được key của thiết bị. Lộ DB hoặc backup là lộ toàn bộ key. Nên lưu hash (sha256), chỉ hiện key **một lần** khi tạo, list chỉ hiện prefix. | `hotel.service.ts` `createApiKey/listApiKeys/validateApiKey` | Cao |
| C4 | ✅ `validateApiKey` không kiểm tra hotel còn `isActive`: hotel đã deactivate thì tablet vẫn chat được. Key cũng không có hạn dùng (`expiresAt`). | `validateApiKey` | Trung bình |
| C5 | ✅ `AuthService.generateApiKey` (`POST /v1/admin/api-key/generate`) dùng `Math.random()` và gợi ý đưa key vào `API_KEYS` trong env. Đây là cơ chế cũ: `apiKeys` vẫn đọc từ config nhưng không thấy dùng để xác thực. Nên **xóa** endpoint và config cũ (key thật được sinh bằng `crypto.randomBytes` trong `HotelService`). | `auth.service.ts`, `admin.controller.ts` 371 | Thấp |
| C6 | Login (`/v1/auth/login`, `/v1/admin/login`) chỉ có throttle global 60 request/phút/IP. Không khóa tài khoản theo số lần sai, không giới hạn theo username, không log hoặc cảnh báo khi đăng nhập sai nhiều. User không tồn tại thì không chạy bcrypt, nên dò được user qua thời gian phản hồi. | `identity.service.ts` `login`, `app.module.ts` | Trung bình |
| C7 | Đổi mật khẩu có thu hồi refresh token và tăng `tokenVersion`, nhưng access token cũ vẫn dùng được 30 phút (xem A5). **Khóa user hoặc membership không thu hồi refresh token.** Refresh có kiểm tra `isActive` nhưng không kiểm tra membership. Mật khẩu tối thiểu 6 ký tự; admin tạo user thì không kiểm tra độ dài. | `changeOwnPassword`, `disableHotelUser`, `createHotelUser` | Trung bình |
| C8 | Refresh token xoay vòng nhưng **không phát hiện dùng lại**. Token cũ bị dùng lại (bị đánh cắp) thì chỉ trả 401, không thu hồi cả "họ" token. Bảng refresh token cũng không có job dọn bản ghi hết hạn. | `refresh` | Thấp |
| C9 | Env admin và user `platform:manage` là hai đường admin song song. Env admin không có userId, không audit được ai làm và không có 2FA. Nên coi env admin là **tài khoản bootstrap**: tạo user platform đầu tiên rồi tắt, hoặc chỉ dùng được từ mạng nội bộ. | `auth.service.ts`, `admin.controller.ts` login | Trung bình |
| C10 | `enableCors({ origin: '*' })`, không có helmet hay security header. Swagger tắt ở production (tốt). Frontend admin và staff lưu access token và refresh token trong `localStorage`, nên một lỗi XSS là mất refresh token 30 ngày. | `main.ts`, `hospitality-admin`, `hospitality-staff` | Trung bình |
| C11 | Mini-app session token (15 phút) vẫn dùng được khi API key gốc đã bị thu hồi. Token gồm `scopes` và `context` do server ký, có thể chấp nhận được. Tuy vậy strategy không đối chiếu lại `apiKeyId`. | `api-key.strategy.ts` | Thấp |
| C12 | Thư mục frontend `hospitality-transport/.env` chứa bản sao biến secret của backend (`JWT_SECRET`, `ADMIN_PASSWORD`, `CLOUDINARY_API_SECRET`…). Vite chỉ public biến `VITE_*` nên hiện chưa lộ ra bundle, nhưng đây là thói quen nguy hiểm: một lần đổi tên biến là lộ. File không bị git track (tốt). | `hospitality-transport/.env` | Thấp |

## D. API key và scope của thiết bị

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| D1 | Scope là chuỗi tự do: DTO nhận `scopes: string[]` không validate theo danh mục, nên gõ sai scope thì thiết bị âm thầm mất quyền. Đổi `type` mà không gửi `scopes` thì **reset scope về mặc định** (người dùng không biết). | `CreateApiKeyDto/UpdateApiKeyDto`, `updateApiKey` | Trung bình |
| D2 | Scope mặc định của `staff_device` gồm `*:payment:update` cho laundry và transport. Một thiết bị dùng chung ở quầy đổi được trạng thái thanh toán mà không biết **ai** làm (audit chỉ ghi tên key). Nên tách quyền thanh toán: chỉ user đăng nhập mới có, hoặc thiết bị phải nhập PIN nhân viên. | `_defaultScopesForApiKeyType` | Trung bình |
| D3 | Có 2 hệ thống kiểm tra quyền song song: `hasScope` cho API key và `permissions` cho JWT. Mỗi controller tự viết `assertScope`/`assertAnyPermission`, tên quyền gần giống nhau nhưng tách rời (`order:read` và `miniapp:food_order:read`). Rất dễ quên kiểm tra ở route mới. | `staff.controller.ts`, `voice-chat.controller.ts` | Trung bình |

## Kế hoạch sửa

### Giai đoạn 0 – Vá khẩn (gộp vào đợt bảo mật chung, làm trước mọi thứ)

1. **Quyền theo từng hotel (A1, A2).**
   - Đổi actor thành `permissionsByHotel: Record<hotelId, string[]>`, kèm `platformPermissions` riêng.
   - Role lấy theo cặp `(hotelId, roleKey)` có fallback về role global. Không gộp phẳng nữa.
   - `PermissionGuard` kiểm tra `permissionsByHotel[hotelId]` có chứa quyền cần thiết hay không.
   - Có thể giữ field `permissions` cũ để frontend chạy tiếp trong thời gian chuyển đổi.
   - **Đã chốt (Q2):** sẽ có user làm ở nhiều khách sạn với role khác nhau, nên mục này là bắt buộc. Frontend phải gửi khách sạn đang chọn và ẩn/hiện menu theo quyền của khách sạn đó.
   - **Đã chốt (Q1):** chưa có dữ liệu thật, không cần migration token hay membership cũ.
2. **Route theo `:id` phải xác định hotel từ chính bản ghi (B1, B2, A3).**
   - Service nhận thêm `hotelId` và `where: { id, hotelId }`. Không tìm thấy thì trả 404, không trả 403, để không lộ việc id tồn tại.
   - Áp dụng cho: API key, webhook, cùng với các IDOR ở RAG documentId và Scenario `:id`.
3. **Route không có hotel trong request (B3)** phải bắt buộc truyền `hotelSlug`, hoặc tự giới hạn theo `hotelIds` của actor. Không còn kiểu "để trống là lấy tất cả", trừ khi actor là platform.
4. **Catalog (B4), đã chốt Q3:**
   - Mô hình **default của platform + bản ghi đè của khách sạn**.
   - Sửa default chỉ cho `platform:manage`.
   - `catalog:manage` của hotel admin chỉ sửa bản ghi đè của khách sạn mình.
   - Bảng ghi đè và danh sách trường được ghi đè theo từng loại: xem mục 3.1 trong [review-summary-and-decisions.md](review-summary-and-decisions.md) (chờ xác nhận Q18).
5. **Secret mặc định (C1):** khi `NODE_ENV=production` mà `JWT_SECRET` ngắn hơn 32 ký tự, là giá trị mặc định, hoặc `ADMIN_PASSWORD` là mặc định, thì app **không khởi động**.
6. **API key (C3):**
   - Lưu `keyHash` (sha256) và `keyPrefix`.
   - Không cần migration hash key cũ (Q1: chưa có dữ liệu thật). Tạo lại key mới.
   - Chỉ trả key đầy đủ **một lần** khi tạo.
   - List chỉ trả prefix.
7. **Settings secret (B6):** làm cùng [session-analytics A1](session-analytics-review-plan.md). Tách secret ra bảng hoặc field mã hóa, GET settings thì che secret. Sau khi sửa, **đổi toàn bộ secret** đã từng nằm trong settings: VietQR webhook secret, Telegram bot token, webhook secret. Vì chưa có dữ liệu thật, việc này làm trước go-live.

### Giai đoạn 1 – Token và phiên đăng nhập

1. **Kiểm tra `tokenVersion` (A5, C7).**
   - Phương án đề xuất: cache `userId → {tokenVersion, isActive}` trong Redis hoặc bộ nhớ 30–60 giây. `JwtStrategy` so sánh với token, lệch thì trả 401.
   - Khi đổi role, membership hoặc khóa user thì tăng `tokenVersion` và thu hồi refresh token.
   - Rút access token còn **10–15 phút**.
2. **Tách loại token (C2).**
   - Thêm `aud` (`user`, `env_admin`, `mini_app`) và kiểm tra ở mỗi strategy.
   - Mini-app nên dùng secret riêng (`MINI_APP_JWT_SECRET`).
   - Bỏ nhánh "`role === 'admin'` là admin". Chỉ tin `type: 'env_admin'` + `aud` đúng.
3. **Login (C6).**
   - Throttle riêng cho login: 5–10 lần/phút theo IP và theo identifier.
   - Khóa tạm (ví dụ 15 phút) sau N lần sai.
   - Luôn chạy bcrypt, kể cả khi không có user, để không lộ user qua thời gian phản hồi.
   - Log `auth.failed`.
4. **Refresh token (C8):** phát hiện token bị dùng lại thì thu hồi toàn bộ token của user. Thêm cron dọn token hết hạn.
5. **Chính sách mật khẩu:** tối thiểu 8 ký tự, áp dụng cả khi admin tạo user. Thêm chức năng "buộc đổi mật khẩu lần đầu" cho user do admin tạo.
6. **Env admin (C9):** đổi thành tài khoản bootstrap. Có cờ `ENV_ADMIN_ENABLED`, khuyến nghị tắt sau khi đã có user platform, và audit tách riêng.

### Giai đoạn 2 – Dọn mô hình quyền

1. **Mặc định deny (A4).** `PermissionGuard` không thấy `@RequirePermissions` thì chặn, trừ route `@Public` hoặc `@SelfOnly` (chỉ đọc hoặc sửa dữ liệu của chính mình). Monitor yêu cầu `platform:manage` hoặc `monitor:read`.
2. **Gộp kiểm tra API key và user thành một chỗ (D3).**
   - Dùng decorator chung `@RequireAccess({ permission, scope })` và guard chung, đọc được cả `req.user.scopes` lẫn `permissionsByHotel`.
   - Thống nhất tên quyền (bỏ `order:read` lặp với `miniapp:food_order:read`).
3. **Danh mục scope và permission (D1).**
   - Validate với danh mục khi tạo hoặc sửa API key và role.
   - Đổi `type` thì UI hỏi có reset scope không.
4. **Quyền thanh toán trên thiết bị dùng chung (D2):** bỏ `*:payment:update` khỏi `staff_device` mặc định, hoặc bắt nhập PIN nhân viên để audit biết ai làm.
5. **`createHotelUser` (B5):**
   - User đã tồn tại thì **gửi lời mời** (user xác nhận), không gắn thẳng.
   - Response không trả PII của user khác.
6. **Unique role (A6):** dùng partial unique index `WHERE "hotelId" IS NULL` cho role global.
7. **API key:**
   - Kiểm tra hotel `isActive` (C4).
   - Thêm `expiresAt` tùy chọn.
   - Bỏ `generateApiKey` cũ và `API_KEYS` (C5).

### Giai đoạn 3 – Frontend và hạ tầng

1. Refresh token dùng **cookie httpOnly, Secure, SameSite=Strict**. Access token giữ trong bộ nhớ, không dùng `localStorage` (C10).
2. CORS theo whitelist domain từ env. Thêm `helmet`.
3. Dọn file `.env` của các frontend: chỉ giữ biến `VITE_*`/`NEXT_PUBLIC_*`. Thêm `.env.example` cho từng app (C12).
4. 2FA (TOTP) cho `platform:manage` và `hotel_admin`. Làm sau, không gấp.

### Test cần có khi sửa

- Ma trận quyền: user có membership ở 2 hotel với role khác nhau. Gọi các route admin của từng hotel, kỳ vọng chỉ có quyền đúng theo hotel đó.
- Mỗi route `/:id` (api-key, webhook, document, scenario): user hotel A dùng id của hotel B, kỳ vọng 404.
- Route không có `hotelSlug`: user thường chỉ thấy dữ liệu hotel của mình.
- Token cũ sau khi đổi mật khẩu hoặc bị khóa: kỳ vọng 401 trong vòng thời gian cache.
- Test quét tự động: mọi route phải có `@Public`, `@SelfOnly` hoặc `@RequirePermissions`/scope. CI fail nếu có route mới thiếu.

## Câu hỏi cho anh/chị

Bốn câu dưới đây lần lượt là Q2, Q3, Q9, Q10 trong file tổng hợp. Q1 (đã có khách sạn và dữ liệu thật chưa) cũng ảnh hưởng mức khẩn cấp của Giai đoạn 0.

1. Có user nào thực sự làm việc ở **nhiều khách sạn** với các role khác nhau không (ví dụ quản lý chuỗi)? Câu trả lời quyết định phần chuyển đổi A1: nếu chưa có thì migration đơn giản hơn nhiều.
2. Catalog (dịch vụ, trạng thái, bộ phận, mini-app) do **platform** quản lý, hay mỗi khách sạn được tùy biến bản riêng? (B4)
3. Có còn dùng env admin (`/v1/admin/login`) trong vận hành không, hay mọi người đã đăng nhập bằng user thật? (C9)
4. Thiết bị staff dùng chung ở quầy có cần đổi trạng thái thanh toán không? (D2)

## Liên quan

- [session-analytics-review-plan.md](session-analytics-review-plan.md): A1 secret trong context, A3 session không theo hotel.
- [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md): A1 WebSocket của API key, A3 Telegram token.
- [rag-review-plan.md](rag-review-plan.md): IDOR documentId, `extractHotelIds`, path traversal khi upload.
- [scenario-review-plan.md](scenario-review-plan.md): IDOR `:id`, SSRF ở `webhook_call`.
- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): D1 chat tin `dto.hotelId`.
