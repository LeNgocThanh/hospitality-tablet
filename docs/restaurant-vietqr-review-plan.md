# Restaurant/Food-order và VietQR – Kết quả review code và kế hoạch sửa

Trạng thái: **đợt 1 (Giai đoạn 0) đã code** trên nhánh `fix/restaurant-vietqr-batch1`, chưa merge. Đợt 2–3 chưa code.

Phạm vi:
- Backend:
  - `libs/restaurant/src/restaurant.service.ts` (1.359 dòng) và 7 entity: `food_categories`, `food_items`, `food_menus`, `food_menu_entries`, `restaurant_tables`, `food_orders` (+ items, status logs), `food_promotion_rules`, `dining_sessions` (+ payments, events).
  - `libs/vietqr/src/vietqr.service.ts` và 2 entity `payment_transactions`, `vietqr_webhook_logs`.
  - `apps/gateway/src/controllers/restaurant.controller.ts` (API khách), `vietqr-webhook.controller.ts`, `vietqr-payment-webhook.service.ts`.
  - `apps/gateway/src/admin/restaurant-admin.controller.ts` (API admin, upload Cloudinary).
  - Phần food-order trong `staff.controller.ts`, mini-app session token trong `voice-chat.controller.ts` và `auth/api-key.strategy.ts`.
- Frontend: `hospitality-food-order/src` (Vite, ~1.800 dòng), cách tablet mở mini-app (`buildMiniAppUrl` trong `hospitality-tablet/src/App.tsx`).
- Phần laundry trong webhook VietQR chỉ ghi chú, review kỹ ở plan laundry.

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt: [review-summary-and-decisions.md](review-summary-and-decisions.md).

Ký hiệu: ✅ = đã kiểm chứng bằng chạy thử hoặc đọc code.

Bối cảnh đã chốt:
- Q1: chưa có dữ liệu thật, được đổi schema và reset DB dev.
- Q2: có user làm nhiều khách sạn, quyền phải theo từng khách sạn.
- Q21: tablet đặt cố định trong phòng, dữ liệu khách tách theo lượt lưu trú (`stayId`).

## Tóm tắt nhanh

Nghiệp vụ được thiết kế khá đầy đủ: bill gom nhiều order, snapshot món, size/topping, combo, promotion có stack/budget, payment từng phần, đối soát VietQR có log. Vấn đề nằm ở **ranh giới tin cậy**:
- Webhook "đã nhận tiền" có thể bị gọi giả mà không cần secret.
- Khách tự chọn phòng/bàn/bill để ghi order và tự chọn bàn để xem bill người khác.
- Payload Casso/SePay thật bị ValidationPipe xóa nên tự động đối soát không chạy.

Phải sửa nhóm A và B trước khi bật VietQR hoặc QR bàn ở khách sạn thật.

## A. Thanh toán VietQR – tiền và xác nhận thanh toán

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | ✅ **Webhook xác nhận thanh toán không bắt buộc secret.** `verifyWebhookSecret` trả `true` khi khách sạn chưa cấu hình `webhookSecret`. Route là `@Public`, `hotelId` là slug công khai, mã bill `DS-...` hiện ngay trên app khách. Bất kỳ ai cũng gửi được `POST /v1/vietqr/restaurant/webhook/<slug>` với `{"content":"FOOD DS-XXX","amount":<tổng bill>}` → bill thành **đã thanh toán**, không có đồng nào về tài khoản. Khách tự làm cho bill của chính mình cũng được. | `vietqr.service.ts` `verifyWebhookSecret` (dòng 224) | **Rất cao** |
| A2 | ✅ **Mã bill/order đoán được:** `DS-${Date.now().toString(36)}`, `FO-...` theo mili-giây (ví dụ `DS-MXSGDG70`, `DS-MXSGDG7H`). Kết hợp A1 và A6: dò mã theo khoảng thời gian để đánh dấu đã trả hoặc đọc thông tin bill. Không có unique index cho `sessionCode`/`orderCode`, hai request cùng mili-giây sẽ trùng mã. | `createDiningSession` (dòng 515), `createOrder` (dòng 548), entity | Cao |
| A3 | ✅ **Payload Casso và SePay thật bị xóa trước khi vào code:** `VietqrWebhookDto` chỉ khai báo `amount`, `reference`, `content`, `description`, `transactionId`, còn ValidationPipe dùng `whitelist: true`. Chạy thử:<br>• payload Casso `{error, data:[{tid, amount, description}]}` còn `{}`;<br>• payload SePay `{id, gateway, transferType, transferAmount, content, referenceCode}` chỉ còn `{content}`.<br>Kết quả: lỗi `INVALID_PAYMENT_AMOUNT`, parser Casso/SePay trong `vietqr.service.ts` không bao giờ nhận được dữ liệu. Doc [vietqr-payment.md](vietqr-payment.md) ghi đã hỗ trợ Casso/SePay là chưa đúng thực tế. | `vietqr-webhook.controller.ts`, `restaurant.controller.ts` (DTO), `main.ts` | Cao |
| A4 | Xác thực không theo chuẩn của provider:<br>• secret nhận qua `?secret=` trên URL, lộ trong log của reverse proxy, provider và trình duyệt;<br>• so sánh bằng `===`, không constant-time;<br>• SePay gửi secret dạng header `Authorization: Apikey ...`, Casso webhook v2 ký HMAC (header `X-Casso-Signature`), code không đọc cả hai. Thực tế muốn chạy phải nhét secret vào query.<br>(Chi tiết header cần đối chiếu tài liệu provider lúc làm.) | `verifyWebhookSecret`, các controller webhook | Cao |
| A5 | ✅ **Có thể ghi nhận payment không kiểm số tiền:** `markTransactionFromIncoming` gặp transaction đã `matched` thì trả về luôn, còn handler restaurant vẫn gọi `confirmDiningQrPayment`. Nếu lần chuyển thứ hai có `transactionId` mới, ví dụ khách gọi thêm món rồi chuyển tiếp mà không mở lại QR, payment được cộng với **bất kỳ số tiền nào** gửi lên. | `vietqr-payment-webhook.service.ts` `confirmRestaurantPayment`, `vietqr.service.ts` dòng 139 | Cao |
| A6 | ✅ **Webhook trả nguyên bill cho người gọi:** response `{ ok, status, session }` chứa `orders`, `payments`, `events`, `guestName`, `guestPhone`. Kết hợp A1 và A2, người ngoài không đăng nhập vẫn đọc được bill và SĐT khách. Response lỗi cũng tiết lộ mã bill có tồn tại hay không. | `vietqr-payment-webhook.service.ts` dòng 105 | Cao |
| A7 | Chống ghi trùng chưa chắc chắn:<br>• `dining_payments` không có unique `(hotelId, method, reference)`, hai lần webhook đến cùng lúc ghi 2 payment;<br>• khi provider không gửi `transactionId` (generic), reference rơi về mã bill, **lần trả thứ hai hợp lệ bị coi là `duplicate`** và tiền thật không được ghi;<br>• `confirmTransactionManually` không kiểm trạng thái, admin bấm "Xác nhận tay" hai lần (hoặc bấm trên giao dịch đã `matched`) sẽ cộng payment hai lần;<br>• không dùng transaction DB hay khóa dòng. | `confirmDiningQrPayment` (dòng 1021), `confirmTransactionManually` (dòng 171), admin `payment-transactions/:id/confirm` | Cao |
| A8 | SePay gửi cả giao dịch **tiền ra** (`transferType: "out"`) nhưng code không lọc. Khi đã sửa A3, một lần chuyển đi có nội dung chứa mã bill sẽ bị tính là khách đã trả. Casso gửi mảng `data[]` nhưng code chỉ xử lý phần tử đầu, các giao dịch còn lại bị bỏ. | `parseSepayWebhook`, `parseCassoWebhook` | Trung bình (chặn sau A3) |
| A9 | Nội dung chuyển khoản dễ hỏng và lộ thông tin:<br>• `transferContent = prefix + mã bill + (bàn \| phòng \| **tên khách**)`;<br>• nhiều app ngân hàng bỏ dấu tiếng Việt, cắt độ dài (nên giữ ≤ 25 ký tự) hoặc bỏ ký tự `-`. Khi `DS-ABC` thành `DSABC`, regex `FOOD\s+([A-Z0-9-]+)` trả về `DSABC` và không tìm thấy bill;<br>• khi không có prefix, `extractReference` trả **cả chuỗi nội dung** in hoa làm mã;<br>• tên khách đi vào sao kê ngân hàng và tới provider bên thứ ba. | `transferContent` (dòng 241), `extractReference` (dòng 230) | Trung bình |
| A10 | Ảnh QR lấy từ dịch vụ ngoài `img.vietqr.io`:<br>• gửi số tài khoản, số tiền, nội dung (kèm tên khách) sang bên thứ ba;<br>• phụ thuộc uptime của họ, mất mạng ra ngoài thì không có QR.<br>Có thể tự sinh payload VietQR (chuẩn EMVCo/NAPAS, CRC16) và render QR ngay trên app. | `createPaymentRequest` (dòng 69) | Trung bình |
| A11 | Không kiểm tiền tệ: bill có `currency` khác VND vẫn sinh QR với số tiền đó như VND. | `getDiningSessionVietqr` | Thấp (hiện mặc định VND) |
| A12 | ✅ App food-order **poll 10 giây/lần**. Mỗi lần poll khi bill chưa trả, app gọi `GET .../vietqr`, endpoint này **ghi** `payment_transactions` (`createOrUpdatePendingTransaction`). Một bàn mở app 1 giờ tạo ~360 lần UPDATE. Khi remaining = 0 (ví dụ bill toàn món 0đ), endpoint trả lỗi 400 liên tục. | `hospitality-food-order/src/App.tsx` `refreshTrackedBill`, `refreshVietqrPayment` | Trung bình |
| A13 | Không ai được báo khi có tiền vào:<br>• webhook `matched` hay `amount_mismatch` không gọi `notifyFoodOrderEvent`, thu ngân phải tự mở tab Bills;<br>• `amount_mismatch` (khách chuyển thiếu/thừa) không có cảnh báo;<br>• tolerance luôn là 0, không cấu hình được. | `vietqr-payment-webhook.service.ts` | Trung bình |
| A14 | `vietqr_webhook_logs.payload` lưu raw payload (tên và số tài khoản người chuyển) vô thời hạn, chưa có retention. `webhookSecret`, số tài khoản cùng các secret khác vẫn nằm trong `hotel.settings` ([hotel D3](hotel-service-registry-review-plan.md)). | entity log | Trung bình |
| A15 | Hai bộ route webhook song song: `/v1/vietqr/:scope/...` (canonical) và `/v1/restaurant/vietqr/...`, `/v1/laundry/vietqr/...` (cũ), mỗi bộ có DTO riêng. Sửa A3/A4 phải sửa cả hai. Chưa có khách sạn thật (Q1) nên nên bỏ route cũ. | `restaurant.controller.ts`, `vietqr-webhook.controller.ts` | Thấp |

## B. Bảo mật order và bill phía khách

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| B1 | ✅ **Khách tự chọn phòng/bàn để ghi order.** `roomNumber = dto.roomNumber \|\| context.roomNumber`, `tableCode = dto.tableCode \|\| context.tableCode`, tức giá trị client gửi **đè** context của API key. App food-order cho **gõ tự do** mã bàn và số phòng. Hệ quả:<br>• tablet phòng 101 đặt món giao phòng 205;<br>• order được gộp vào **bill đang mở của phòng 205** (`findOrCreateDiningSession` tìm theo `roomNumber`). | `restaurant.controller.ts` `createOrder` (dòng 195), `findOrCreateDiningSession` (dòng 486), food-order `submitOrder` | **Rất cao** |
| B2 | ✅ **Khách tự chọn bill để gộp:** `metadata.diningSessionId` từ client được dùng thẳng. Có id bill đang mở là ghi order vào bill người khác. Các field khác trong `metadata` (`actor`, `sessionId`, `menuId`, `fulfillmentType`) cũng do client tự đặt. `actor` được ghi vào audit log. | `findOrCreateDiningSession`, `createOrder` | Cao |
| B3 | ✅ **Xem, hủy và lấy QR bill của người khác bằng `tableCode` hoặc `sessionId` trên query.** `getGuestOrder`/`getGuestDiningSession` cho qua nếu `tableCode` query trùng bàn của order, hoặc `sessionId` query trùng `metadata.sessionId`, mà giá trị này cũng do client đặt lúc tạo order. Mọi key có `miniapp:food_order:read` trong khách sạn (kể cả QR bàn công khai) đều xem được bill bàn khác kèm tên/SĐT và **hủy order** của bàn đó. | `restaurant.service.ts` dòng 1061, 1071; `restaurant.controller.ts` `cancelOrder` | **Rất cao** |
| B4 | ✅ **API key nằm trên URL:**<br>• tablet luôn gắn `apiKey=<key của phòng>` vào URL mini-app, **kể cả khi đã xin được `miniAppToken`**, nên token ngắn hạn mất tác dụng;<br>• QR bàn in sẵn cũng chứa `apiKey`, ai chụp QR là có key dùng lâu dài;<br>• key nằm trong lịch sử trình duyệt, log proxy và header Referer. | `hospitality-tablet/src/App.tsx` `buildMiniAppUrl`, `hospitality-food-order/src/api/client.ts` | Cao |
| B5 | ✅ Mini-app session token:<br>• `context` trong body **đè** context của API key (`{...req.user.context, ...body.context}`), client tự ký được token "phòng 205";<br>• `scopes` = toàn bộ scope của key, không thu hẹp theo `appKey`;<br>• token hết hạn sau 15 phút, food-order không có cơ chế làm mới (không bắt 401). Khách mở app quá 15 phút thì poll trạng thái món và bill đều lỗi. | `voice-chat.controller.ts` `createMiniAppSessionToken`, food-order `client.ts` | Cao |
| B6 | Bàn ăn dùng QR tĩnh, không có "phiên bàn": khách đã về vẫn gọi món vào bàn cũ được, người chụp ảnh QR cũng gọi được. `findOrCreateDiningSession` **gộp nhóm khách mới vào bill chưa đóng của nhóm trước** cùng bàn. Phòng cũng vậy, khách mới nhận phòng bị gộp vào bill chưa đóng của khách trước (liên quan Q21/`stayId`). | `findOrCreateDiningSession` | Cao |
| B7 | `media/delete` nhận `publicId` bất kỳ, không kiểm có thuộc khách sạn `:slug` hay không. Mọi khách sạn dùng chung thư mục Cloudinary, nên manager khách sạn A **xóa được ảnh món của khách sạn B**. `media/upload` không giới hạn loại file và dung lượng. | `restaurant-admin.controller.ts` `deleteMedia`, `uploadMedia` | Trung bình |
| B8 | Staff trên thiết bị dùng chung (API key có `order:status:update`) đổi được trạng thái và **trạng thái thanh toán** từng order (đã ghi ở [notifications-hitl Q10](notifications-hitl-review-plan.md)). | `staff.controller.ts` `food-orders/:id/*` | Trung bình |
| B9 | `postMessage(..., '*')` từ food-order lên tablet: payload chứa `orderId`, bàn, phòng và tổng tiền. Tablet cần kiểm `event.origin` theo `miniApp.url` (kiểm lại khi review frontend). | food-order `postMiniAppEvent` | Thấp |

## C. Tính đúng của order, giá và bill

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| C1 | ✅ **Không validate `items`:**<br>• `quantity: "abc"` thành `NaN`, tổng tiền `"NaN"`, insert lỗi 500;<br>• `quantity: 1.5` hay `100000` được chấp nhận;<br>• không giới hạn số dòng; `itemId` không kiểm định dạng. | `buildOrderLine` (dòng 795), `CreateFoodOrderDto` | Cao |
| C2 | **Order rỗng vẫn được tạo:** nếu mọi món đều hết hàng, bị tắt hoặc sai id, `orderLines` rỗng nhưng vẫn tạo order 0đ, tạo bill và **gửi thông báo cho bếp**. | `createOrder` | Cao |
| C3 | **Giá theo menu do client chọn:**<br>• `menuId` gửi kèm từng món được dùng để lấy `priceOverride` mà không kiểm menu đó có bật và **đang trong giờ áp dụng** hay không. Khách gửi `menuId` của menu happy-hour đã tắt hoặc ngoài giờ là mua được giá rẻ;<br>• món không cần nằm trong menu đang mở, gọi món bữa sáng lúc 22:00 vẫn được. | `loadMenuEntriesForOrder`, `buildOrderLine` | Cao |
| C4 | Option/modifier không kiểm:<br>• nhóm `required` bị bỏ trống vẫn qua;<br>• nhóm `single` (size) nhận nhiều giá trị và cộng cả hai `priceDelta`;<br>• `priceDelta` âm không bị chặn ở admin;<br>• món con trong combo hết hàng vẫn bán combo. | `resolveAppliedOptions`, `buildComboDetails` | Trung bình |
| C5 | ✅ **Giờ theo múi giờ server:** `isMenuActiveNow` và `isPromotionActive` dùng `getHours()`/`getDay()` của máy chủ. Container không đặt `TZ` nên mặc định UTC: menu sáng 06:30–10:00 VN mở lúc 13:30–17:00 VN, promotion theo giờ và theo thứ lệch 7 tiếng. Orchestrator thì đã dùng `hotel.settings.timezone`, nên bot và app trả lời khác nhau. | `restaurant.service.ts` dòng 376, 1328 | Cao |
| C6 | Promotion:<br>• `usageCount`/`budgetUsed` kiểm trước, cộng sau, không khóa, nên hai order cùng lúc vượt `usageLimit`/`budgetLimit`;<br>• **hủy order không hoàn lại** lượt dùng và ngân sách;<br>• không giới hạn theo khách/lượt lưu trú. | `resolvePromotions`, `incrementPromotionUsage` (dòng 477), `cancelGuestOrder` | Trung bình |
| C7 | Không kiểm soát chuyển trạng thái order: `updateOrderStatus` nhận mọi trạng thái (`ready` về `submitted`...). Staff hủy order **đã thanh toán** thì `total` của bill giảm nhưng `paidTotal` giữ nguyên, bill dư tiền mà không có luồng hoàn tiền. Hủy của khách và của staff kiểm-rồi-ghi không khóa (race). | dòng 1196, 1222 | Trung bình |
| C8 | Hai nguồn sự thật cho thanh toán:<br>• `PATCH orders/:id/payment-status` (admin và staff) sửa `paymentStatus` từng order mà không tạo `DiningPayment`;<br>• lần `recalculateDiningSessionTotals` tiếp theo **ghi đè lại** trạng thái thanh toán của mọi order theo bill. Thao tác tay của staff bị mất. | `updateOrderPaymentStatus`, `syncDiningSessionOrderPayments` | Trung bình |
| C9 | Báo cáo doanh thu cộng `order.total` của order có `paymentStatus = 'paid'`. Bill trả một phần: mọi order là `partially_paid`, nên doanh thu = 0. Không dựa trên `dining_payments` như doc mô tả. `from/to` parse theo UTC (cùng lỗi múi giờ). | `getReport` (dòng 1282), `listOrders` | Trung bình |
| C10 | `createOrder` ghi 6–8 lần (session, order, items, log, event, recalculation, promotion) **không có transaction**, lỗi giữa chừng để lại order không có món hoặc bill sai tổng. `recalculateDiningSessionTotals` đọc-tính-ghi không khóa, hai order cùng lúc làm tổng bill sai. | `createOrder`, `recalculateDiningSessionTotals` | Trung bình |
| C11 | Không kiểm bàn: `tableCode` không tồn tại hoặc bàn `inactive`/`maintenance` vẫn tạo order (lưu `tableCode`, `tableId = null`). `source` nhận chuỗi tùy ý, kể cả `staff`. | `restaurant.controller.ts` `createOrder` | Thấp |
| C12 | Chưa có **thuế VAT, phí phục vụ**, làm tròn tiền và xuất hóa đơn. Bill chỉ có `subtotal − discount = total`. Phần lớn khách sạn ở VN cần dòng "phí phục vụ 5%" và "VAT 8%/10%" (xem Q29). | toàn module | Trung bình (nghiệp vụ) |
| C13 | Food-order gửi `metadata.menuIds` (mảng), backend đọc `metadata.menuId` (đơn) cho snapshot và `countOrdersByMenuId`. Nên **xóa menu không bao giờ thấy "đang dùng trong order"** và xóa luôn menu entries. Snapshot từng món vẫn đúng nhờ `items[].menuId`. | `countOrdersByMenuId`, food-order `submitOrder` | Thấp |

## D. Hiệu năng, cấu trúc, đa ngôn ngữ

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| D1 | Không phân trang: `listOrders` admin trả **toàn bộ** order của khách sạn kèm items. Báo cáo cũng dựa trên hàm này. `listDiningSessions` cố định 200. | `listOrders`, `getReport` | Trung bình |
| D2 | `getActiveMenu` và `listEnabledMenusWithEntries` mỗi lần gọi đều load mọi menu + entries + combo con. App và bot gọi thường xuyên nhưng không có cache. | dòng ~185–210 | Thấp |
| D3 | `loadItemsWithComboChildren` `findBy({ id: In(...) })` không lọc `hotelId` rồi mới lọc trong bộ nhớ. Kết quả đúng nhưng nên lọc ở SQL. | | Thấp |
| D4 | Không có test nào cho `libs/restaurant` và `libs/vietqr`, kể cả phần tính tiền và đối soát. | | Trung bình |
| D5 | Food-order chỉ có giao diện vi/en (đúng thứ tự ưu tiên). Tên món và nhóm option dạng `Record<lang,string>` đã sẵn cho zh/ja. Label mặc định trong backend (`'Kich co'`) không dấu. Text audit (`Chuyển trạng thái`, `Khách huỷ order`) hardcode tiếng Việt. | `modifierGroupsForItem`, các note | Thấp |

## Kế hoạch sửa

### Giai đoạn 0 – Trước khi bật VietQR hoặc QR bàn cho khách thật (gộp vào đợt bảo mật chung)

1. **Webhook VietQR (A1, A4, A6):**
   - Khi `vietqr.enabled = true` mà thiếu secret thì từ chối webhook (`VIETQR_WEBHOOK_NOT_CONFIGURED`). Admin không lưu được cấu hình bật VietQR khi thiếu secret.
   - Chỉ nhận secret qua header, so sánh `timingSafeEqual`, bỏ `?secret=`.
   - Hỗ trợ xác thực gốc của provider: SePay `Authorization: Apikey ...`; Casso kiểm chữ ký HMAC theo tài liệu hiện hành, có chống replay theo timestamp.
   - Response webhook chỉ trả `{ ok, status }`, không trả bill.
   - Rate limit riêng cho route webhook.
2. **Nhận đúng payload (A3, A8, A15):**
   - Route webhook đọc raw body (bỏ DTO whitelist), hoặc mỗi provider một DTO đủ field.
   - SePay chỉ nhận `transferType = "in"`; Casso xử lý mọi phần tử `data[]`.
   - Gộp về một bộ route `/v1/vietqr/:scope/...`, bỏ route cũ.
   - Viết test bằng payload mẫu thật của Casso/SePay.
3. **Idempotent và đúng tiền (A5, A7):**
   - Unique `(hotelId, providerTransactionId)` trên `payment_transactions` và unique `(hotelId, method, reference)` trên `dining_payments`.
   - Xác nhận thanh toán trong **một transaction DB** có `SELECT ... FOR UPDATE` bill/transaction.
   - Transaction đã `matched` thì không xử lý tiếp. Giao dịch mới cho bill đã có transaction matched phải đi qua kiểm số tiền (tạo transaction mới theo remaining).
   - Thiếu `transactionId` thì dùng hash (số tiền + nội dung + thời gian giao dịch) làm khóa chống trùng, không dùng mã bill.
   - `confirmTransactionManually` chỉ chạy từ `pending`/`amount_mismatch`.
4. **Mã bill/order (A2, A9):**
   - Sinh ngẫu nhiên, chỉ chữ in hoa và số, không ký tự `-`, ví dụ `DS7K3QX9`. Unique `(hotelId, sessionCode)` và `(hotelId, orderCode)`.
   - `transferContent = <PREFIX><CODE>` ngắn, không dấu, **không tên khách**.
   - `extractReference` match không phân biệt `-`/khoảng trắng; không tìm thấy mã thì trả rỗng, không lấy cả chuỗi.
5. **Order khách lấy context từ server (B1, B2, B5, C11):**
   - `roomNumber`/`tableCode` lấy từ context của API key hoặc token. Client chỉ được gửi khi key không gắn vị trí (key `online`), và khi đó order room-delivery **chờ lễ tân xác nhận** (Q26).
   - Bỏ `metadata.diningSessionId` từ client. Backend tự tìm bill theo context (bàn + phiên bàn, phòng + `stayId`).
   - Whitelist `metadata` khách được gửi: chỉ `fulfillmentType`, `menuIds`.
   - Mini-app token: `context` chỉ lấy từ API key (body chỉ thêm `preferredLang`). `scopes` thu hẹp theo `appKey`. Có endpoint làm mới token, hoặc tablet gửi token mới qua `postMessage`.
   - Kiểm bàn tồn tại và `active`. `source` dùng `@IsIn` và không cho khách gửi `staff`.
6. **Quyền xem/hủy bill phía khách (B3):**
   - Bỏ việc dùng `tableCode`/`sessionId` trên query làm bằng chứng sở hữu.
   - Quyền dựa trên claim của key/token: cùng `apiKeyId` + cùng `stayId` (phòng) hoặc cùng phiên bàn (bàn).
   - Ẩn `guestPhone` trong response phía khách.
7. **Bỏ API key trên URL (B4):**
   - Tablet chỉ truyền `miniAppToken`, không truyền `apiKey`.
   - QR bàn chứa **mã bàn có chữ ký** (hoặc token bàn ngắn hạn), không chứa API key. Backend đổi mã đó lấy token phiên bàn (gắn với B6/Q25).
8. **Validate order (C1, C2, C3):**
   - DTO lồng (`ValidateNested`):
     - `quantity` nguyên 1–50;
     - tối đa 50 dòng;
     - `itemId` dạng UUID;
     - `note` ≤ 500 ký tự.
   - Không còn dòng hợp lệ thì **từ chối** (`ORDER_EMPTY`), không tạo order 0đ. Món hết hàng thì báo lại cụ thể cho khách.
   - Chỉ nhận món thuộc menu **đang bật và đang trong giờ** (theo múi giờ khách sạn). `priceOverride` chỉ lấy từ menu đó.
9. **B7:** `deleteMedia` chỉ nhận `publicId` có tiền tố `<folder>/<slug>_`. Upload giới hạn MIME ảnh/video và dung lượng (ví dụ 5 MB ảnh, 50 MB video). Mỗi khách sạn một thư mục con.

### Giai đoạn 1 – Đúng tiền, đúng giờ, đúng quy trình

1. **C5:** dùng `hotel.settings.timezone` cho menu, promotion và báo cáo (dùng chung helper thời gian với [hotel C1](hotel-service-registry-review-plan.md)). Đặt `TZ=UTC` rõ ràng trong container để mọi chỗ còn sót đều lộ ra khi test.
2. **B6 – phiên bàn và phiên phòng:**
   - Phiên bàn: QR chỉ gọi món khi bàn đang có phiên mở. Phiên mở khi staff "mở bàn" hoặc lần quét đầu tùy Q25, đóng khi thanh toán xong hoặc staff đóng bàn. Nhóm khách mới không gộp vào bill cũ.
   - Phòng: bill gắn `stayId` (theo Q21/Q24). Kết thúc lượt lưu trú thì bill mở phải được chốt (thu tiền hoặc chuyển `room_charge`).
3. **Thanh toán một nguồn sự thật (C7, C8, C9):**
   - Mọi thay đổi thanh toán đi qua `DiningPayment` (kể cả tiền mặt, thẻ, `room_charge`). Bỏ hoặc khóa `PATCH orders/:id/payment-status`.
   - Thêm `refund`/`void` dạng payment âm có lý do và người duyệt.
   - Hủy order đã thanh toán thì bắt buộc chọn hoàn tiền hoặc chuyển sang bill khác.
   - Báo cáo doanh thu tính từ `dining_payments`, theo ngày của khách sạn.
4. **C7:** bảng chuyển trạng thái order: `submitted → accepted → preparing → ready → served → completed`, `cancelled` từ các bước trước `served`. Kiểm bằng `UPDATE ... WHERE status = :from`.
5. **C6:** cộng lượt dùng và ngân sách promotion bằng câu `UPDATE ... WHERE usageCount < limit` trong transaction của order. Hủy order thì hoàn lại. Thêm giới hạn theo `stayId`/phiên bàn.
6. **C10:** `createOrder` và `recalculateDiningSessionTotals` chạy trong một transaction, khóa dòng bill.
7. **A12, A13:**
   - QR chỉ tạo hoặc cập nhật transaction khi khách bấm "Thanh toán QR" hoặc khi `remaining` đổi. Poll chỉ đọc.
   - Webhook `matched`/`amount_mismatch` gửi thông báo `food_order.payment.*` cho bộ phận restaurant/thu ngân.
   - `tolerance` cấu hình được (mặc định 0).
8. **A10, A11:** tự sinh payload VietQR (EMVCo/NAPAS) và render QR ở frontend; `img.vietqr.io` chỉ là tùy chọn. QR chỉ bật khi bill là VND.
9. **C4:** kiểm nhóm option `required`/`single`, chặn `priceDelta` âm ở admin, kiểm món con của combo còn hàng.
10. **C12, Q29:** thêm cấu hình `serviceChargePercent`, `vatPercent`, `pricesIncludeVat` theo khách sạn. Bill lưu từng dòng `serviceCharge`, `vat`, `rounding`. Hóa đơn điện tử để sau (cần nhà cung cấp hóa đơn).

### Giai đoạn 2 – Cấu trúc và vận hành

1. D1: phân trang và lọc theo ngày cho `orders`, `dining-sessions`; báo cáo dùng câu SQL tổng hợp thay vì load toàn bộ.
2. D2: cache ngắn hạn menu đã resolve theo khách sạn, xóa cache khi admin sửa menu, món hay giá.
3. A14:
   - Retention cho `vietqr_webhook_logs` (ví dụ 180 ngày, cấu hình được, đi cùng chính sách Q5/Q19).
   - Che số tài khoản người chuyển trong log.
   - Chuyển `webhookSecret` và thông tin tài khoản sang kho secret riêng (theo [rbac B6](rbac-identity-auth-review-plan.md) / hotel D3).
4. D4: test cho tính giá (menu override, option, combo, promotion stack/cap), đối soát (payload Casso/SePay, trùng, lệch tiền, race), chuyển trạng thái và múi giờ.
5. Tách `restaurant.service.ts` thành `MenuService`, `OrderService`, `DiningBillService`, `PromotionService`.
6. D5, C13: label backend có dấu theo ngôn ngữ phiên (vi/en trước); thống nhất `menuIds`.

## Tiến độ

### Đợt 1 – đã code (2026-12-18, nhánh `fix/restaurant-vietqr-batch1`)

| Mục | Đã làm |
|---|---|
| A1, A4, A6 | Secret bắt buộc (`VIETQR_WEBHOOK_NOT_CONFIGURED`), chỉ qua header (`x-vietqr-secret`, `Authorization: Apikey` của SePay, `Bearer`, `secure-token` của Casso v1), so sánh constant-time. Response chỉ `{ ok, success, total, results[{status}] }`. |
| A3, A8, A15 | Body webhook nhận nguyên dạng; SePay lọc `transferType`, Casso xử lý mọi `data[]` và bỏ số âm. Bỏ route cũ `/v1/restaurant/vietqr/*`, `/v1/laundry/vietqr/*`. Reconcile tối đa 500 dòng. |
| A5, A7 | Khoá chống trùng theo mã giao dịch provider (thiếu thì băm nội dung). Chỉ dùng transaction `pending`. Unique index `payment_transactions(hotelId, providerTransactionId)` và `dining_payments(hotelId, method, reference)` cho QR. Ghi payment trong transaction DB có `pessimistic_write` trên bill. Xác nhận tay chỉ chạy một lần (cập nhật có điều kiện). |
| A2, A9, A11 | Mã `DS`/`FO` + 8 ký tự Crockford ngẫu nhiên, unique theo khách sạn. Nội dung chuyển khoản `<PREFIX> <MÃ>`, không tên khách. Trích mã chịu được mất khoảng trắng/dấu `-`; không thấy thì rỗng. QR chỉ cho VND. |
| B1, B2, B5, C11 | Key gắn phòng/bàn: vị trí lấy từ key. Key không gắn vị trí: khách được nhập (Q26), số phòng tự nhập tạo bill riêng `roomVerified=false`. Bỏ `metadata.diningSessionId` từ client; gộp bill qua guest token. `metadata` chỉ nhận `fulfillmentType`, `menuIds`; `sessionId` lấy từ mini-app token đã ký. Mini-app token: context chỉ từ key, scope thu hẹp theo app, làm mới được bằng chính token. Bàn phải tồn tại và `active`; `source` giới hạn. |
| B3 | Quyền xem/huỷ/lấy QR: `X-Guest-Token` (HMAC theo id bill, secret `GUEST_TOKEN_SECRET` hoặc `JWT_SECRET`) hoặc key gắn vị trí + bill do key đó tạo. Che SĐT, không trả `events` cho khách. |
| B4 (một phần) | Tablet không gắn `apiKey` lên URL mini-app, chỉ truyền token; không có token thì báo lỗi. Food-order tự làm mới token. QR bàn in sẵn vẫn chứa key → đợt 3 cùng T2. |
| B7 | `media/delete` chỉ nhận `publicId` có tiền tố `<folder>/<slug>_`. Upload chỉ ảnh (≤ 5 MB) và video (≤ 50 MB). |
| C1, C2, C3 | DTO lồng có validate; service kiểm lại số lượng. Món không bán được → `ITEMS_UNAVAILABLE`; ngoài menu đang mở → `ITEMS_NOT_IN_ACTIVE_MENU`; rỗng → `ORDER_EMPTY`. Giá override chỉ từ menu đang mở. |
| C5 | Menu và promotion tính theo `hotel.settings.timezone` (mặc định `Asia/Ho_Chi_Minh`). |
| D4 (một phần) | 37 test mới: `vietqr.service.spec.ts`, `vietqr-payment-webhook.service.spec.ts`, `restaurant.service.spec.ts`. Thêm map `@app/vietqr`, `@app/laundry` vào jest. |

Kiểm thử: type-check backend, admin, tablet, food-order sạch. Toàn bộ jest: 198/199 test qua. Ba suite lỗi đều có từ trước: 2 test orchestrator không compile, `scenario-export` sai 1 kỳ vọng. Chạy gateway với DB dev: 4 unique index tạo được. Gọi thử webhook: hotel chưa có secret bị từ chối; sai secret và secret trên query trả 401; SePay đúng secret trả `unmatched`/`ignored` đúng; route cũ trả 404.

Lưu ý khi triển khai:
- Hai hotel trên DB dev đang bật VietQR mà **chưa có `webhookSecret`**, nên webhook của chúng giờ bị từ chối. Cần nhập secret trong admin.
- Dữ liệu dev cũ có mã `DS-...`/`FO-...` vẫn đọc được, nhưng webhook chỉ khớp mã định dạng mới.

### Đợt 2 – đã code (2026-12-18, cùng nhánh `fix/restaurant-vietqr-batch1`)

| Mục | Đã làm |
|---|---|
| Q28, A13 | Tiền về luôn ghi vào bill đúng số thực nhận. Giao dịch phân loại `matched` / `within_tolerance` / `partial` / `overpaid` / `unmatched` (không tìm thấy bill thì lưu `targetType = unassigned`). Lưu số cần thu lúc tiền về, chênh lệch, nội dung, raw payload, `needsReview`, `reviewReason`. `vietqr.toleranceAmount`: lệch trong ngưỡng, nếu thiếu thì ghi dòng `adjustment`. Admin: danh sách cần tra soát, đánh dấu cách xử lý (có người xử lý, thời điểm, ghi chú), gán giao dịch chưa khớp vào bill. Thông báo `dining_payment.received` / `needs_review` (ưu tiên cao) / `refunded` cho bộ phận nhà hàng. |
| Q29 | `restaurant.billing` (phí phục vụ %, VAT %, giá đã gồm VAT, VAT trên phí phục vụ, làm tròn). Tính ở cấp bill, tỷ lệ chụp vào `billingSnapshot` khi tạo bill. Cột mới `serviceChargeTotal`, `vatTotal`, `roundingTotal`. Admin: form settings, dòng phí trên chi tiết bill và hoá đơn in. Food-order: hiện dòng phí, số đã trả, tiền thừa. |
| C8 | `dining_payments.kind` (`payment`/`refund`/`adjustment`). Hoàn tiền và huỷ khoản thu bằng dòng âm, bắt buộc lý do, không vượt số đã thu, mỗi khoản huỷ một lần. `PATCH orders/:id/payment-status` trả `ORDER_PAYMENT_MANAGED_BY_BILL` cho order có bill. |
| C9 | Báo cáo: tiền thực thu từ `dining_payments` (thu − hoàn) theo ngày khách sạn; tách tiền món, phí phục vụ, VAT, làm tròn; theo hình thức thanh toán. |
| C7 | Chỉ đi tới, huỷ khi chưa kết thúc; cập nhật có điều kiện trong transaction có khoá bill (`ORDER_STATUS_CONFLICT`). Huỷ order của bill đã thu tiền ghi sự kiện `bill.overpaid`. |
| C6 | Cộng lượt dùng/ngân sách bằng UPDATE có điều kiện; promotion vừa hết thì tính lại order không có nó. Huỷ order hoàn lượt dùng và ngân sách (một lần). |
| C10 | `createOrder` ghi order, món, log, sự kiện, promotion, tổng bill trong một transaction; khoá dòng bill khi gộp order. Tính lại tổng bill luôn trong transaction có khoá. |
| A10 | Payload VietQR EMVCo/NAPAS (`qrPayload`, CRC16). `bankCode` nên là BIN 6 số; có bảng mã ngắn cho ngân hàng phổ biến. App food-order tự vẽ QR bằng thư viện `qrcode` (thêm 2026-12-22); không có payload thì dùng ảnh `img.vietqr.io`. |
| A12 | Endpoint QR không ghi DB khi số tiền/nội dung không đổi. Food-order chỉ gọi lại khi số còn phải trả đổi. |
| C4 | `OPTION_REQUIRED`, `OPTION_SINGLE_ONLY`, `OPTION_INVALID`; admin chặn `priceDelta` âm; combo có món con hết hàng thì không bán. |

Kiểm thử: type-check backend, admin, food-order, tablet sạch (trừ các spec lỗi từ trước). Jest: 3 suite liên quan 66/66 test qua; toàn bộ 227/228, 3 suite lỗi đều có từ trước. Jest dùng mapper chung `@app/<lib>` cho mọi lib. Chạy gateway với DB dev: schema tự thêm 11 cột mới; webhook SePay với mã bill không tồn tại và nội dung không có mã đều thành mục `unmatched` cần tra soát, gửi lại cùng giao dịch trả `duplicate`. Dữ liệu test và secret tạm đã xoá.

Lưu ý khi triển khai:
- Bill đang mở trước đợt 2 không có `billingSnapshot` nên không có phí phục vụ/VAT; chỉ bill mới có.
- Trước khi bật phí phục vụ/VAT cho khách sạn, kiểm lại giá menu đã gồm VAT hay chưa.
- `qrPayload` cần quét thử bằng app ngân hàng thật trước go-live.

### Đợt 3 (phần 1) – phiên bàn T2, đã code 2026-12-22 (cùng nhánh, chưa commit)

| Mục | Đã làm |
|---|---|
| B4, B6, Q25 | QR bàn **không chứa API key**: URL food-order có `hotelId`, `tableCode`, `v` (= `restaurant_tables.qrVersion`), `sig` (HMAC, secret `TABLE_QR_SECRET` → `GUEST_TOKEN_SECRET` → `JWT_SECRET`). Admin lấy tham số qua `GET tables/:id/qr-link`; **Đổi QR** (`POST tables/:id/rotate-qr`) tăng version, mọi QR in trước đó hết hiệu lực. |
| | Endpoint công khai `POST /v1/restaurant/table-sessions` (giới hạn 20 lần/phút/IP): kiểm chữ ký, version, bàn `active` → mini-app token 15 phút `apiKeyType = table_qr`, context `{ tableCode, qrVersion }`. Làm mới token kiểm lại bàn và version (`TABLE_QR_EXPIRED`). Token bàn **không** được coi là "key gắn vị trí": không xem được bill của nhóm khách trước, chỉ xem bill của mình qua guest token. |
| | `restaurant.tableOrderingMode`: `confirm_first_order` (mặc định, T2), `staff_open` (T1), `open` (T3). T2: order đầu tiên của bill bàn chưa xác nhận vào trạng thái `draft` (chưa vào bếp, chưa tính vào tổng bill), thông báo "Bàn X có khách mới – cần xác nhận". Staff chuyển `draft → submitted` (nút **Xác nhận order**) thì bill được đánh dấu `tableConfirmedAt`, order sau vào thẳng bếp. Bếp/bar không thấy order `draft`. T1: chưa mở bàn thì `TABLE_NOT_OPEN`; **Mở bàn** (`POST tables/:id/open`) tạo/xác nhận bill bàn. |
| | Food-order: mở bằng QR đã ký thì đổi lấy token trước request đầu; QR sai/đã đổi báo "QR hết hiệu lực"; order chờ xác nhận hiện hướng dẫn. Admin: nút Mở bàn, QR, Đổi QR; settings chọn chế độ. |

Kiểm thử: type-check backend, admin, food-order sạch; jest 233/234 (3 suite lỗi có từ trước); thêm test chữ ký QR, QR version cũ, order `draft`/`submitted`, `TABLE_NOT_OPEN`, xác nhận bill. Chạy gateway với DB dev: QR đúng cấp token; sai chữ ký và sai version trả `TABLE_QR_INVALID`; token đọc được context, menu và làm mới được. Không ghi dữ liệu (chỉ thêm cột `qrVersion`).

Lưu ý khi triển khai:
- **Phải in lại QR cho mọi bàn**: QR cũ có API key vẫn chạy (luồng cũ) cho tới khi vô hiệu hoặc xoá key đó.
- Khách cùng bàn quét QR trong lúc bill bàn đang mở thì gộp vào bill đó (gọi món nhóm). Nhóm khách sau chỉ có bill mới khi bill cũ đã đóng.

### Đợt 3 (phần 2) – đã code 2026-12-22

- **Cảnh báo bàn mở quá lâu**: cron 5 phút (`RestaurantIdleTableService`) tìm bill bàn `open`/`payment_pending` không có hoạt động (order, thanh toán: mốc `updatedAt` của bill) quá `settings.restaurant.tableIdleWarnHours` giờ (trống = 3, `0` = tắt, kẹp 1–48). Gửi thông báo `dining_table.idle` cho bộ phận `restaurant` (ưu tiên cao nếu còn tiền phải thu), một lần cho mỗi mốc hoạt động (`metadata.idleWarnedActivityAt`; có hoạt động mới rồi lại im thì báo lại). Không tự đóng bill. Gửi lỗi thì không đánh dấu, lần quét sau thử lại.
- **Staff app**: màn **Bàn** (bàn trống/đang phục vụ/chờ xác nhận, tiền còn phải thu, số order chờ xác nhận, hoạt động cuối) với nút **Mở bàn** / **Xác nhận bàn**; trong Hộp việc, order `draft` có khung cảnh báo và nút **Xác nhận order** (`draft → submitted`).
- API staff: `GET /v1/staff/me/restaurant/tables` (quyền `miniapp:food_order:read`), `POST /v1/staff/me/restaurant/tables/:id/open` (quyền `miniapp:food_order:status:update`).
- Admin: ô "Cảnh báo bàn mở quá lâu (giờ)" trong settings khách sạn.
- Staff mobile chưa có màn Bàn; nút nhận việc của mobile đưa order `draft` sang `preparing`, cũng tính là xác nhận bàn.

### Rà soát đồng bộ toàn bộ app (2026-12-22)

Kiểm tra mọi app có phần nhà hàng theo luồng mới (order `draft`, trạng thái chỉ đi tiến, tiền ghi ở bill, option bắt buộc):

| App | Đã sửa |
|---|---|
| Backend | Catalog mặc định: `draft` = "Chờ xác nhận" (đổi nhãn cũ "Nháp" nếu khách sạn chưa tự sửa), huỷ được `draft`, SLA `draft` 3 phút. Huỷ bill đã thu tiền bị chặn (`DINING_SESSION_HAS_PAYMENTS`, phải hoàn tiền trước). Đóng bill thì huỷ order `draft` còn lại; huỷ bill thì huỷ mọi order chưa kết thúc. API staff đóng bàn `POST /v1/staff/me/restaurant/dining-sessions/:id/close`. |
| Admin | Chọn trạng thái order chỉ hiện bước tiến + huỷ, lỗi hiện đúng mã backend. Staff inbox, guest inbox (SLA "Cần xác nhận order bàn"), supervisor hiểu `draft`. Notification rule có thêm `dining_payment.*`, `dining_table.idle`, `food_order.status.submitted/cancelled`. Form món giữ và sửa được cờ **Bắt buộc** của nhóm option (trước đây lưu món là mất cờ này). |
| Staff web | Trạng thái order chỉ đi tiến; màn Bàn có thêm **Đóng bàn** khi bill đã thu đủ. Sửa 4 lỗi type có sẵn từ trước (import thiếu). |
| Staff mobile | Nhãn `draft` và các trạng thái nhà hàng; khung cảnh báo + nút **Xác nhận order** cho order `draft`. |
| Tablet | Nhãn `draft` của order = "Chờ xác nhận" (5 ngôn ngữ). |
| Mini-app đặt món | Kiểm nhóm option bắt buộc trước khi gửi, đánh dấu "bắt buộc" trên giỏ; báo lỗi rõ cho `OPTION_*`, `DINING_SESSION_CLOSED`, `PROMOTION_UNAVAILABLE`. |

Staff mobile: đã có màn Bàn và thu tiền (xem mục dưới).

### Thu tiền tại bàn trên staff app (2026-12-22)

- Màn **Bàn** → **Thu tiền / xem bill**: món đã xác nhận, tiền món, giảm giá, phí phục vụ, VAT, làm tròn, tổng, đã thu, còn phải thu (hoặc thu thừa cần tra soát), lịch sử các khoản.
- Ghi thu: tiền mặt (nhập "khách đưa" để tính tiền thối, tiền thối không ghi vào bill), thẻ (mã POS), chuyển khoản đã kiểm tra (mã giao dịch), khác. Không cho thu tay vượt số còn phải trả (`PAYMENT_EXCEEDS_BALANCE`, kiểm trong transaction đã khoá bill nên hai người thu cùng lúc không thu trùng). Không có "ghi nợ phòng" (chờ PMS); VietQR không nhập tay.
- **VietQR cho khách**: staff hiện QR số còn lại trên máy, khách quét; tiền về thì webhook ghi vào bill, màn hình tự cập nhật (hỏi lại mỗi 5 giây).
- **Huỷ khoản thu nhập nhầm**: bắt buộc lý do, ghi dòng âm, giữ lịch sử; khoản QR không huỷ ở đây (tra soát ở admin).
- **Đóng bàn** khi đã thu đủ: phục vụ (`status:update`) hoặc thu ngân (`payment:update`) đều làm được.
- Quyền: xem bill cần `miniapp:food_order:read`; ghi/huỷ khoản thu cần `miniapp:food_order:payment:update` (vai trò Thu ngân có sẵn).
- API: `GET /v1/staff/me/restaurant/dining-sessions/:id`, `GET …/:id/vietqr`, `POST …/:id/payments`, `POST …/:id/payments/:paymentId/void`, `POST …/:id/close`.

### Màn Bàn trên staff mobile (2026-12-22)

Tab **Bàn** (hiện khi có `miniapp:food_order:read`), cùng API và quy tắc với staff web: danh sách bàn tự làm mới 30 giây, kéo để làm mới; Mở/Xác nhận bàn; **Thu tiền / xem bill** (tiền mặt có tính tiền thối, thẻ, chuyển khoản đã kiểm tra, khác; không vượt số còn phải thu); **VietQR cho khách** vẽ ngay trên máy từ `qrPayload` (dùng lõi thuần JS của thư viện `qrcode`, không thêm module native; dự phòng ảnh `qrImageUrl`), bill tự cập nhật mỗi 5 giây khi tiền về; huỷ khoản thu nhập nhầm với lý do nhập ngay trong màn; **Đóng bàn** khi đã thu đủ.

### Còn lại

- Công nợ phòng R1 (Q30): **hoãn**, sẽ thiết kế cùng module PMS đầy đủ (lượt lưu trú, check-in/check-out, folio), không vá riêng trong restaurant.

## Câu hỏi cho anh/chị

| # | Câu hỏi | Trạng thái |
|---|---|---|
| Q25 | QR bàn hoạt động thế nào (phiên bàn)? | **Đã chốt 2026-12-18: T2** – khách tự mở phiên, staff xác nhận order đầu. **Đã code 2026-12-22** (đợt 3 phần 1 và 2: QR ký số, staff app, cảnh báo bàn mở lâu). |
| Q26 | Đặt món giao phòng ngoài tablet có cho tự nhập số phòng? | **Đã chốt:** vẫn cho nhập. Go-live gần như mỗi phòng một tablet; ngoài tablet thì staff đặt hộ bằng máy staff. Kiểm soát chặt khi go-live. |
| Q27 | Nguồn đối soát khi go-live, ai đăng ký tài khoản provider? | **Đã chốt 2026-12-18: SePay**, theo mục P1 (mỗi khách sạn tự đăng ký). |
| Q28 | Trả một phần, chuyển thừa, lệch nhỏ? | **Đã chốt:** cho phép, nhưng lưu nguyên nội dung giao dịch và có cảnh báo để tra soát. |
| Q29 | Phí phục vụ, VAT, hóa đơn điện tử? | **Đã chốt:** có phí phục vụ và VAT, nhập trong settings. Hóa đơn điện tử để sau. |
| Q30 | "Tính vào phòng" và folio trước khi có PMS? | **Đã chốt 2026-12-18: R1** – công nợ phòng theo `stayId`, lễ tân thu khi trả phòng. **Hoãn 2026-12-22**: làm cùng module PMS đầy đủ (lượt lưu trú, folio). |

## Thiết kế chờ chốt (thảo luận 2026-12-18)

### Q25 – Phiên bàn

Nguyên tắc chung cho mọi phương án:
- QR in trên bàn **không chứa API key**. QR chứa `hotel + tableCode + chữ ký` (đổi `qrVersion` để vô hiệu QR cũ khi bị lộ).
- Quét QR thì backend cấp **token phiên bàn** gắn với `diningSessionId`. Nhiều điện thoại cùng bàn dùng chung một phiên (gọi món nhóm).
- Phiên đóng (đã thanh toán, hoặc staff đóng bàn) thì mọi token của phiên hết hiệu lực. Nhóm khách sau mở phiên mới, không gộp bill cũ.
- Bàn chưa có phiên mở: khách vẫn xem menu và bấm "Gọi nhân viên", chưa gọi món được (tùy phương án).

| Phương án | Cách chạy | Ưu | Nhược |
|---|---|---|---|
| T1. Staff mở bàn | Staff bấm "Mở bàn T05" trên staff app, khách mới gọi món được. | Chặt nhất. | Thêm thao tác mỗi lượt khách; staff quên mở là khách không gọi được. |
| T2. Khách tự mở, staff xác nhận order đầu (**đề xuất mặc định**) | Lần quét đầu tạo phiên `chờ xác nhận`. Order đầu tiên hiện trên staff app "Bàn T05 có khách mới", staff xác nhận thì vào bếp. Các order sau của cùng phiên vào thẳng bếp. | Ít thao tác, vẫn chặn gọi món giả từ xa. | Order đầu chậm thêm một bước xác nhận. |
| T3. Mở tự do | Như hiện tại nhưng có token phiên và tự đóng khi thanh toán. | Đơn giản. | Không chặn được ảnh chụp QR. |

Đề xuất: làm cấu hình `restaurant.tableOrderingMode = staff_open | confirm_first_order | open` theo khách sạn, mặc định `confirm_first_order`. Phiên bàn để quá N giờ không có order mới thì cảnh báo staff đóng bàn (không tự đóng khi còn nợ).

### Q27 – Nguồn đối soát (đề xuất P1)

- Code làm theo **adapter provider** (`generic`, `sepay`, `casso`, sau này API ngân hàng). Ưu tiên làm **SePay** trước: phổ biến ở VN, webhook xác thực bằng API key đơn giản, chi phí thấp. Casso làm sau theo cùng interface.
- **Mỗi khách sạn tự đăng ký** tài khoản provider gắn với tài khoản ngân hàng của khách sạn. Tiền đi thẳng vào tài khoản khách sạn, platform không giữ tiền. Platform chỉ lưu cấu hình và secret của từng khách sạn (trong kho secret, không trong `hotel.settings`).
- Xác nhận tay luôn có, dùng khi chưa có provider hoặc provider lỗi.

### Q28 – Tra soát giao dịch (đã chốt hướng)

- Trạng thái giao dịch: `matched`, `partial` (thiếu), `overpaid` (thừa), `within_tolerance` (lệch nhỏ trong ngưỡng), `unmatched` (không tìm thấy bill), `duplicate`.
- Mọi giao dịch đều ghi nhận vào bill theo **đúng số tiền thực nhận**: thiếu thì bill `partially_paid`, thừa thì bill hiện "dư X".
- Mọi trạng thái khác `matched` đều tạo **mục cần tra soát**: lưu raw payload và nội dung chuyển khoản, gửi thông báo cho thu ngân/bộ phận restaurant, hiện trong danh sách "Cần tra soát" ở admin. Staff ghi cách xử lý (hoàn tiền mặt, giữ làm tip, trừ vào bill khác) rồi đánh dấu đã tra soát; có audit người xử lý.
- Settings: `vietqr.toleranceAmount` (mặc định 0; ví dụ 1.000đ).

### Q29 – Phí phục vụ và VAT (đã chốt hướng)

- Settings theo khách sạn (`restaurant.billing`): `serviceChargePercent` (ví dụ 5), `vatPercent` (ví dụ 8 hoặc 10), `pricesIncludeVat` (giá menu đã gồm VAT hay chưa), `vatOnServiceCharge` (mặc định có), `roundingUnit` (ví dụ 1.000đ hoặc không làm tròn).
- Tính ở cấp **bill**: `subtotal − discount = net`, `serviceCharge = net × %`, `vat` theo `pricesIncludeVat`, `rounding`, `total`. Từng order vẫn giữ `subtotal`/`discount` của nó.
- Tỷ lệ được **chụp vào bill** khi bill được tạo, để đổi settings không làm đổi bill đang mở.
- Báo cáo doanh thu tách: doanh thu món, phí phục vụ, VAT.

### Q30 – Tính vào phòng (phương án để bàn)

- **R1 (đề xuất):** thêm hình thức thanh toán `room_charge`. Chốt bill bằng `room_charge` sẽ tạo một dòng **công nợ phòng** (`room_charges`: `stayId`, phòng, nguồn, số tiền, bill gốc). Lễ tân thấy danh sách công nợ theo lượt lưu trú; khi khách trả phòng (Q24) thì thu tiền và đánh dấu đã thanh toán. Đóng lượt lưu trú khi còn công nợ thì cảnh báo. Khi có PMS thì đẩy từng dòng vào folio PMS.
- Chỉ staff hoặc tablet gắn phòng mới chọn được `room_charge`; có hạn mức theo lượt lưu trú (settings).
- **R2:** chưa làm `room_charge`, khách trả ngay (tiền mặt, thẻ, QR); thêm sau khi có PMS.
- R1 phụ thuộc `stayId` (Q21/Q24), nên làm sau phần `stayId`.

## Liên quan

- [hotel-service-registry-review-plan.md](hotel-service-registry-review-plan.md): B4/Q21 `stayId` dùng cho bill phòng (B3, B6); C1 helper múi giờ (C5); D3 secret trong settings (A14).
- [rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md): B6 secret, phạm vi quyền theo khách sạn của admin restaurant.
- [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md): Q10 thiết bị staff dùng chung đổi thanh toán (B8); thông báo thanh toán (A13).
- [session-analytics-review-plan.md](session-analytics-review-plan.md): `listRecentOrdersForSource` theo `sessionId` cho context LLM cần chuyển sang `stayId`.
- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): bot trả lời menu (`_handleRestaurantMenuQuery`) dùng regex `\b`, cùng lỗi tiếng Việt đã ghi.
- Doc tính năng: [food-order-module.md](food-order-module.md), [vietqr-payment.md](vietqr-payment.md) (đã thêm "Hạn chế đã biết").
- Laundry dùng chung webhook VietQR: A1, A3, A4, A7 cũng áp dụng; laundry lấy `expectedAmount = order.total`, không trừ phần đã trả. Review kỹ ở plan laundry.
