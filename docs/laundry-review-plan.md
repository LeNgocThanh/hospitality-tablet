# Laundry (giặt là) – Kết quả review code và kế hoạch sửa

Trạng thái: **mới review, chưa code** (2026-12-22). Chờ chốt câu hỏi Q31–Q39 rồi mới sửa.

Phạm vi:
- Backend:
  - `libs/laundry/src/laundry.service.ts` (383 dòng) và 6 entity: `laundry_categories`, `laundry_items`, `laundry_prices`, `laundry_orders`, `laundry_order_lines`, `laundry_status_logs`.
  - `apps/gateway/src/controllers/laundry.controller.ts` (API khách), `admin/laundry-admin.controller.ts` (API admin).
  - Phần laundry trong `vietqr-payment-webhook.service.ts`, `staff.controller.ts`, `staff-quick-report.controller.ts`, catalog mặc định trong `libs/hotel/src/hotel.service.ts`.
- Frontend: mini-app `hospitality-laundry` (Vite, ~820 dòng), trang admin `/laundry` (685 dòng), phần laundry trong staff web/mobile.

> Tổng hợp mọi plan và câu hỏi: [review-summary-and-decisions.md](review-summary-and-decisions.md). Doc chức năng: [laundry-mini-app.md](laundry-mini-app.md).

Ký hiệu: ✅ = đã kiểm chứng bằng đọc code hoặc chạy thử.

Bối cảnh đã chốt:
- Q1: chưa có dữ liệu thật, được đổi schema và reset DB dev.
- Q26: đặt dịch vụ từ ngoài tablet vẫn cho nhập số phòng, kiểm soát chặt khi go-live.
- Q27/Q28: VietQR qua SePay; trả thiếu/thừa được ghi lại và đưa vào tra soát.
- Công nợ phòng (R1) và lượt lưu trú hoãn tới module **PMS đầy đủ**.

## Tóm tắt nhanh

Module đơn giản hơn restaurant: catalog đồ → bảng giá theo loại giặt → order → trạng thái → thanh toán một lần. Webhook VietQR đã dùng chung bản đã vá ở đợt restaurant (bắt buộc secret, ghi đúng số nhận, tra soát).

Vấn đề chính:
- **Ranh giới tin cậy ở API khách:**
  - route khách không kiểm scope, nên token QR bàn nhà hàng (ai quét cũng có) tạo được order giặt là;
  - khách tự đổi số phòng dù tablet đã gắn phòng;
  - khách chọn được giá của món khác.
- **Thiếu nghiệp vụ cốt lõi của giặt là khách sạn:**
  - staff không kiểm đếm lại đồ khi nhận;
  - không có giờ lấy và giờ trả đồ;
  - "giặt nhanh" được mô hình hoá hai cách chồng nhau;
  - đổi trạng thái tự do;
  - **không có thông báo nào cho staff**.
- **Thanh toán quá đơn giản:**
  - chỉ một cờ `paymentStatus`, không ghi số tiền;
  - admin xác nhận tay giao dịch chuyển thiếu vẫn đánh dấu order **đã trả đủ**.

## A. Ranh giới tin cậy (API khách)

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | ✅ **Route khách không kiểm scope.** `ApiKeyGuard` chỉ kiểm API key hoặc mini-app token hợp lệ; không route `/v1/laundry/*` nào kiểm `miniapp:laundry:create`/`read`. Token QR bàn nhà hàng (`table_qr`, scope chỉ `food_order`) cũng gọi được `POST /v1/laundry/orders`. Token này công khai (ai quét QR trên bàn cũng có), và order sẽ mang số phòng do người gọi tự nhập. Đây là lỗi **xuyên module**: transport, maintenance, lost-found cũng dùng cùng guard. Liên quan RBAC D3. | `auth/auth.guard.ts`, mọi controller mini-app khách | **Cao** |
| A2 | ✅ **Khách đổi được số phòng dù tablet đã gắn phòng:** `roomNumber: dto.roomNumber \|\| context.roomNumber`, tức là giá trị client gửi lên thắng. Restaurant đã sửa ở đợt 1: key gắn vị trí thì lấy phòng từ key. | `laundry.controller.ts` `createOrder` | Cao |
| A3 | ✅ **Chọn được giá của món khác:** khi client gửi `priceId`, backend chỉ kiểm giá thuộc khách sạn và đang bật, không kiểm `price.itemId === line.itemId`. Ví dụ gửi item "Áo vest" kèm `priceId` của "Khăn tay". | `laundry.service.ts` `createOrder` (dòng 129–139) | Cao |
| A4 | ✅ **Số lượng không được kiểm:**<br>• `quantity: "abc"` → `Math.max(1, NaN)` = `NaN`, tổng order thành `NaN` (Postgres `numeric` chấp nhận NaN);<br>• `1.5` → lỗi 500 vì cột `int`;<br>• không giới hạn số lượng và số dòng;<br>• DTO không validate từng dòng (mảng `lines` để trống kiểu). | `createOrder`, `CreateLaundryOrderDto` | Trung bình |
| A5 | ✅ **Xem/huỷ order bằng `sessionId` do client gửi:** `getGuestOrder` cho xem nếu `metadata.sessionId` trùng `sessionId` trên query, mà giá trị này do chính client đặt lúc tạo order. Ai biết id order và sessionId là xem/huỷ được. Restaurant đã chuyển sang guest token ký số. | `getGuestOrder`, `cancelGuestOrder` | Trung bình |
| A6 | ✅ **Mã order đoán được, có thể trùng:** `LD-${Date.now().toString(36)}`, không có unique index. Webhook VietQR khớp tiền theo mã này. | `createOrder`, entity | Trung bình |
| A7 | ✅ **VietQR vẫn sinh cho order đã huỷ hoặc đã hoàn tiền:** chỉ chặn khi `paymentStatus === 'paid'`. Khách chuyển tiền cho order đã huỷ thì tiền về mà không có gì để gắn. | `laundry.controller.ts` `getOrderVietqr` | Trung bình |
| A8 | Mini-app vẫn đọc `apiKey` từ URL (`?apiKey=`), dù tablet đã chuyển sang `miniAppToken`. Mở link có key là lộ key. | `hospitality-laundry/src/api/client.ts` | Trung bình |

## B. Nghiệp vụ đơn giặt

| # | Vấn đề | Mức |
|---|---|---|
| B1 | **Không có bước kiểm đồ khi nhận.** Thực tế staff lấy túi đồ, đếm lại, thấy khác khai báo (thiếu/thừa món, đồ cần giặt khô thay vì giặt nước, vết bẩn/hỏng sẵn). Hiện không có API sửa dòng order hay tính lại tiền, không ghi nhận tình trạng đồ hoặc ảnh lúc nhận. | Cao |
| B2 | ✅ **Đổi trạng thái tự do:** admin/staff chuyển được từ `completed` về `submitted`, huỷ order đã trả tiền mà không hoàn, không có transaction hay khoá dòng (hai người đổi cùng lúc). Restaurant đã có luật "chỉ đi tiến, huỷ từ trạng thái chưa kết thúc". | Cao |
| B3 | **Không có giờ lấy và giờ trả đồ:** entity có `pickupTime`/`deliveryTime` (chuỗi tự do) nhưng mini-app không cho chọn, không có hạn trả theo dịch vụ (thường/nhanh), không có giờ chốt nhận trong ngày. | Cao |
| B4 | **"Giặt nhanh" mô hình hoá hai cách chồng nhau:**<br>• `serviceType = 'express'` là một loại giặt riêng;<br>• đồng thời mỗi giá có `expressAvailable` + `expressPrice`.<br>Mini-app chỉ dùng cách thứ nhất, admin nhập được cả hai, backend tính giá theo cách thứ hai khi `serviceType = 'express'`. | Trung bình |
| B5 | ✅ **Không có thông báo nào:** tạo order, đổi trạng thái, nhận tiền đều không gửi notification. Catalog khai báo sự kiện `laundry_order.submitted`, `status_changed` nhưng code không phát. Staff chỉ thấy khi mở Hộp việc. | Cao |
| B6 | ✅ `createOrder` không chạy trong transaction: lưu order xong mà lưu dòng lỗi thì còn order rỗng. Tiền tệ lấy theo dòng đầu tiên, không kiểm các dòng cùng tiền tệ. | Trung bình |
| B7 | **Hai lối vào trùng nhau:** Service Registry có dịch vụ `laundry_service` (form tên/phòng/giờ) bên cạnh mini-app laundry; bot có thể mở cái này hoặc cái kia, staff nhận hai loại việc khác nhau cho cùng một nhu cầu. | Trung bình |
| B8 | Không có SLA hay cảnh báo trễ (chưa nhận đồ sau X phút, quá hạn trả). | Trung bình |

## C. Thanh toán

| # | Vấn đề | Mức |
|---|---|---|
| C1 | ✅ **Xác nhận tay giao dịch thiếu tiền vẫn đánh dấu "đã trả đủ":** từ đợt 2, `confirmTransactionManually` nhận cả giao dịch `partial`/`overpaid`, nhưng route laundry `payment-transactions/:id/confirm` luôn gọi `updatePaymentStatus(..., 'paid')`. | **Cao** |
| C2 | **Chỉ có cờ trạng thái, không có số tiền:**<br>• không ghi đã thu bao nhiêu, không thu từng phần;<br>• `refunded` không ghi số hoàn;<br>• admin/staff chuyển `unpaid ↔ paid` tự do, không lý do;<br>• đánh dấu `paid` không cần mã giao dịch;<br>• webhook chuyển thiếu thì order vẫn `unpaid`, không thể hiện "đã nhận một phần". | Cao |
| C3 | Không có phí phục vụ / VAT (restaurant đã có theo Q29). | Trung bình |
| C4 | "Ghi nợ phòng" (`room_charge`) có trong danh sách phương thức nhưng chỉ là nhãn, không đi đâu. Giặt là khách sạn phần lớn tính vào phòng → phụ thuộc module PMS. | Trung bình (chờ PMS) |
| C5 | ✅ Báo cáo:<br>• doanh thu = tổng order có `paymentStatus = paid` theo **ngày tạo order**, không theo ngày thu;<br>• lọc ngày theo giờ server, không theo giờ khách sạn;<br>• `unpaidAmount` tính cả order `refunded`/`voided`. | Trung bình |

## D. Frontend

| # | Vấn đề | Mức |
|---|---|---|
| D1 | Mini-app chỉ có tiếng Việt cứng trong code (nút, toast, nhãn trạng thái). Theo thứ tự ưu tiên cần vi + en trước. | Trung bình |
| D2 | QR thanh toán chỉ dùng ảnh `qrImageUrl` của img.vietqr.io; food-order đã tự vẽ từ `qrPayload` (không phụ thuộc dịch vụ ngoài). | Thấp |
| D3 | Ô số phòng sửa được ngay cả trên tablet đã gắn phòng (đi cùng A2). Không có ô giờ lấy/trả đồ (đi cùng B3). Lỗi gửi order chỉ báo chung chung. | Trung bình |
| D4 | Admin: lọc ngày theo giờ trình duyệt, chuyển trạng thái/thanh toán bằng `window.prompt`, không có màn tra soát chuyển thiếu/thừa như restaurant. | Trung bình |
| D5 | Staff web/mobile: danh sách trạng thái laundry cho chọn lùi bước (giống lỗi restaurant đã sửa); không có bước kiểm đồ, không thu tiền được. | Trung bình |

## E. Test

Không có test nào cho `LaundryService`; webhook laundry chỉ có mock trong spec webhook. *(Đợt 1 đã thêm test cho tạo order, quyền khách, guest token, xác nhận tay.)*

## Kế hoạch sửa đề xuất

### Đợt 1 – Bảo mật và tiền (không cần chốt thêm)

1. **Kiểm scope cho route mini-app khách (A1), làm chung cho mọi mini-app:**
   - decorator `@GuestScope('miniapp:laundry:create')` cùng guard đọc `req.user.scopes`;
   - token `table_qr` chỉ dùng được cho food-order;
   - thêm test quét mọi route khách phải có scope.
2. **Số phòng (A2):** key/token gắn phòng thì luôn lấy phòng từ key, bỏ qua `roomNumber` client gửi.
3. **Giá (A3):** `priceId` phải thuộc đúng `itemId`.
4. **Đầu vào (A4):** số lượng nguyên 1–99, tối đa 50 dòng, validate từng dòng bằng DTO lồng nhau.
5. **Truy cập order khách (A5):** dùng guest token ký số như restaurant, thay cho `sessionId` client gửi.
6. **Mã order (A6):** cùng bộ sinh mã ngẫu nhiên với restaurant, thêm unique index.
7. **VietQR (A7):** chặn order đã huỷ, hoàn tiền hoặc huỷ thanh toán.
8. **Xác nhận tay (C1):** chỉ đánh dấu đã trả khi đủ tiền; thiếu/thừa đi qua luồng tra soát.
9. **Mini-app (A8):** bỏ đọc `apiKey` trên URL.
10. **Transaction (B6):** `createOrder` chạy trong transaction, kiểm cùng tiền tệ.

#### Tiến độ đợt 1 (2026-12-22, nhánh `fix/laundry-batch1`) – đã làm xong

| Mục | Đã làm | File chính |
| --- | --- | --- |
| A1 | `@GuestScope(...)` + `GuestScopeGuard`, gắn ở cấp controller cho restaurant, laundry, transport, maintenance, lost-found. Route xem cần `miniapp:<app>:read`, route tạo/huỷ/upload cần `miniapp:<app>:create`. Route quên khai scope bị chặn (`GUEST_SCOPE_NOT_DECLARED`). Scope cũ `order:create`/`order:read` vẫn được nhận cho food-order. Ba route huỷ trên tablet (`/v1/hotel/{laundry-orders,transport-requests,maintenance-tickets}/:id/cancel`) cũng kiểm scope. | `auth/guest-scope.guard.ts` |
| A2 | Key/token gắn phòng: phòng lấy từ key, bỏ qua `roomNumber` client gửi. Key không gắn phòng: khách tự nhập, order ghi `metadata.roomVerified = false`. | `laundry.controller.ts` |
| A3 | Giá luôn lấy theo item của order; `priceId` không thuộc `itemId` → `LAUNDRY_PRICE_NOT_FOUND`. | `laundry.service.ts` |
| A4 | DTO dòng lồng nhau: `itemId`/`priceId` là UUID, `serviceType` trong danh sách, số lượng nguyên 1–99, 1–50 dòng, giới hạn độ dài chuỗi. Service kiểm lại (`LAUNDRY_QUANTITY_INVALID`, `LAUNDRY_ORDER_TOO_MANY_LINES`). Client không còn gửi được `orderCode`, `status`, `paymentStatus`, `total`, `metadata`. | `laundry.controller.ts`, `laundry.service.ts` |
| A5 | Tạo order trả `guestAccessToken` (HMAC, dạng `<orderId>.<sig>`). Xem/huỷ/VietQR dùng header `X-Guest-Token`, hoặc key gắn phòng đã tạo order. Không nhận `sessionId` client gửi; `metadata.sessionId` chỉ lấy từ mini-app token đã ký. Số điện thoại trả cho khách được che. | `laundry-utils.ts`, `laundry.service.ts` |
| A6 | Mã `LD` + 8 ký tự Crockford base32 ngẫu nhiên, unique index `(hotelId, orderCode)`, trùng thì sinh lại (tối đa 3 lần). Webhook đổi sang `bodyLength: 8`; mã cũ `LD-XXXXXXXX` vẫn khớp (`getOrderByCode` thử thêm dạng có `-`). | `laundry-utils.ts`, entity, `vietqr-payment-webhook.service.ts` |
| A7 | Không sinh VietQR cho order `cancelled`, thanh toán `refunded`/`voided`, hoặc tổng tiền ≤ 0 (`reason: LAUNDRY_ORDER_NOT_PAYABLE`). | `laundry.controller.ts` |
| A8 | Mini-app không đọc `apiKey`/`xApiKey`/`key` trên URL nữa (`VITE_API_KEY` chỉ dùng khi dev). Lưu `guestAccessToken` trong lịch sử order ở máy, gửi kèm khi xem/huỷ/lấy QR. Giới hạn số lượng 99 trong giỏ. | `hospitality-laundry/src/api/client.ts`, `App.tsx` |
| B6 | Lưu order, dòng và log trong một transaction. Các dòng khác tiền tệ → `LAUNDRY_ORDER_MIXED_CURRENCY`. | `laundry.service.ts` |
| C1 | Route xác nhận tay chỉ nhận giao dịch `laundry_order`. Giao dịch nhận thiếu → `PAYMENT_AMOUNT_SHORT`, trừ khi staff gửi `acceptShortfall: true` (admin hỏi lại bằng hộp xác nhận). Nhận thừa → đánh dấu đã trả, ghi chú phần thừa cần hoàn. Order đã trả thì không đổi trạng thái. | `laundry-admin.controller.ts`, admin `laundry/page.tsx` |
| Thêm | `listRecentOrdersForSource` không có nguồn lọc thì trả rỗng (trước đây trả mọi order của khách sạn). | `laundry.service.ts` |

Test: `guest-scope.guard.spec.ts` (gồm test quét mọi route khách của 5 controller), `laundry.service.spec.ts`, `laundry-admin.controller.spec.ts`.

Lưu ý khi triển khai:
- Tablet không gắn phòng (`context.roomNumber` trống) không còn xem/huỷ được order theo key; phải dùng guest token. Theo Q21, tablet đặt cố định trong phòng nên cần gắn phòng cho key.
- Key/mini-app token bị chỉnh tay bỏ scope `miniapp:<app>:*` sẽ bị chặn ở route của app đó (trước đây vẫn gọi được).
- Order tạo trước đợt 1 không có guest token: chỉ xem được qua key gắn phòng đã tạo order.

Còn tồn (ngoài phạm vi đợt 1, ghi lại để không quên):
- `GET /v1/hotel/activities/my-recent` vẫn nhận `sessionId`/`tableCode` từ query để lọc hoạt động gần đây của mọi mini-app (lỗi giống A5, xuyên module).
- Mini-app food-order, transport, maintenance, lost-found vẫn đọc `apiKey` trên URL (giống A8).
- Transport, maintenance, lost-found còn lấy phòng từ client (`dto.roomNumber || context.roomNumber`) và xem/huỷ bằng `sessionId` (giống A2, A5): sửa khi review từng module.
- Webhook vẫn đánh dấu `paid` cho order đã huỷ nếu tiền về đủ: xử lý cùng luồng hoàn tiền ở đợt 2.

### Đợt 2 – Nghiệp vụ (theo quyết định Q31–Q39)

Đợt 2 lớn nên chia 4 phần, làm lần lượt. Mỗi phần commit riêng.

**2a. Quy trình đơn giặt** (chỉ laundry)
- Luật chuyển trạng thái (B2):
  - chỉ đi tiến;
  - huỷ được từ trạng thái chưa kết thúc;
  - order đã thu tiền thì phải hoàn trước khi huỷ;
  - đổi trạng thái chạy trong transaction có khoá dòng.
- Thêm trạng thái `inspected` (đã kiểm đồ) và `awaiting_guest` (chờ khách xác nhận giá mới, Q32).
- Giặt nhanh (B4, Q33): bỏ mô hình chồng chéo.
  - `express` thành cờ cấp order, không còn là một loại giặt.
  - Phụ phí % lấy theo settings, mặc định +50%.
  - Dữ liệu cũ (`serviceType = 'express'`, `expressPrice`) được chuyển sang mô hình mới.
- Giờ lấy/trả (B3, Q34):
  - settings theo khách sạn và loại dịch vụ: khung giờ lấy đồ, giờ chốt nhận, thời gian xử lý thường/nhanh;
  - khách chọn khung giờ lấy đồ;
  - backend tính `promisedAt` (hạn trả).
- Thông báo (B5) và cảnh báo trễ (B8):
  - sự kiện `laundry_order.submitted`, `status.*`, `payment.*`;
  - cron cảnh báo khi chưa lấy đồ sau X phút hoặc quá `promisedAt`.
- Service Registry (B7, Q37): dịch vụ Giặt là mở thẳng mini-app, bỏ form và submission riêng.

#### Tiến độ 2a (2026-12-22, nhánh `fix/laundry-2a`) – đã làm xong

| Mục | Đã làm | File chính |
| --- | --- | --- |
| B2 | Trạng thái: `submitted → accepted → inspected → processing → ready → delivered → completed`, chỉ đi tiến (được nhảy bước), huỷ khi chưa kết thúc. Order đã thu tiền thì không huỷ được (`LAUNDRY_ORDER_HAS_PAYMENT`). Đổi trạng thái chạy trong transaction, khoá dòng. Khách chỉ huỷ được order `submitted`, kiểm lại trong khoá. Gửi lại đúng trạng thái hiện tại chỉ lưu ghi chú (báo cáo nhanh "thiếu 1 áo"). Bảng trạng thái `laundry_order` có trong status catalog. | `laundry.service.ts` `transitionOrderStatus`, `hotel.service.ts` |
| B4 / Q33 | Giặt nhanh là cờ `express` của order: phụ phí % (mặc định 50%) trên tiền giặt, lưu `expressSurcharge`. Không còn loại giặt `express` và giá giặt nhanh từng món: giá cũ kiểu này bị tắt khi khởi động (ghi `metadata.disabledReason`), admin không tạo được nữa. | `laundry-schedule.ts`, `laundry.service.ts` |
| B3 / Q34 | Settings `laundry.express` và `laundry.schedule`: khung giờ lấy đồ, giờ chốt, giờ trả, số ngày cho chọn trước, số ngày cộng thêm theo loại giặt (giặt khô +1), thời gian lấy đồ khi không chọn giờ. Catalog trả `ordering` (khung giờ còn chọn được, theo giờ khách sạn). Order lưu `pickupWindowStart/End` và `promisedAt` (hạn trả do backend tính). | `laundry-schedule.ts`, `laundry.controller.ts`, admin cài đặt khách sạn |
| B5 | Thông báo `laundry_order.submitted`, `.cancelled`, `.status_changed`, `.payment.<trạng thái>` từ mini-app, staff web/mobile, báo cáo nhanh, admin và webhook VietQR. Không có rule thì gửi bộ phận buồng phòng. | `notifications.service.ts` `notifyLaundryOrderEvent` |
| B8 | Cron 5 phút: `laundry_order.pickup_overdue` (hết khung lấy đồ mà chưa lấy) và `laundry_order.overdue` (quá `promisedAt` mà chưa trả), mỗi order báo một lần. Tắt bằng `laundry.slaAlerts = false`. | `laundry-sla.service.ts` |
| B7 / Q37 | Dịch vụ "Giặt là" trong Service Registry có CTA `mini_app` → bot và tablet mở thẳng mini-app; route submit form từ chối (`SERVICE_OPENS_MINI_APP`). Bản ghi cũ dùng CTA form được chuyển khi khởi động. Tablet không hiện ô trùng. | `hotel.service.ts`, `orchestrator.service.ts`, tablet |
| Giao diện | Mini-app: chọn khung giờ lấy đồ, bật giặt nhanh, xem phụ phí và hạn trả, báo lỗi rõ. Admin: trạng thái chỉ đi tiến, cột giặt nhanh/hạn trả, bỏ giá giặt nhanh, cài đặt giờ/giặt nhanh, sự kiện thông báo mới. Staff web/mobile: trạng thái chỉ đi tiến, nhãn mới, thẻ việc hiện giặt nhanh + hạn trả (quá hạn tô đỏ). Mobile "nhận việc" chuyển sang `accepted` thay vì nhảy thẳng `processing`. | các app |

Test: `laundry-schedule.spec.ts`, `laundry.service.spec.ts` (giặt nhanh, hạn trả, luật trạng thái), `laundry-sla.service.spec.ts`.

Để lại cho phần sau:
- Trạng thái `awaiting_guest` (khách xác nhận giá mới) làm cùng bước kiểm đồ ở 2c; `inspected` hiện chỉ là bước staff tự chuyển.
- Huỷ order đã thu tiền phải hoàn trước: luồng hoàn tiền thật làm ở 2b (sổ giao dịch).
- Webhook vẫn đánh dấu `paid` cho order đã huỷ nếu tiền về đủ: xử lý ở 2b.
- Đổi cài đặt giờ/giặt nhanh chỉ áp dụng cho order mới (phụ phí và hạn trả được chụp vào order).

**2b. Sổ giao dịch dịch vụ dùng chung và bộ tính phí/thuế** (Q35, Q36; ảnh hưởng cả restaurant)

Đã chốt (23/12/2026):
- Restaurant trong 2b chỉ dùng chung bộ tính; gộp `dining_payments` vào sổ chung để sau.
- Ghi vào phòng chỉ khi số phòng đã xác thực (tablet/key gắn phòng, hoặc staff xác nhận); có hạn mức mỗi phòng.
- Hoàn tiền/điều chỉnh: staff có quyền thu tiền laundry làm được; vượt ngưỡng thì phải là quản lý (quyền `billing:refund:approve`).
- Thuế mặc định laundry: VAT 8%, giá đã gồm VAT, không phí phục vụ.
- Order cũ có cờ `paid`/`refunded`: tự tạo dòng sổ chuyển đổi.

Thiết kế:

1. Lib mới `libs/billing` (`@app/billing`):
   - Bộ tính `computeBill`, `normalizeBillingSettings`, `roundMoney`, `zonedRange` chuyển từ restaurant sang; `restaurant-billing.ts` chỉ re-export nên restaurant tính y như cũ.
   - `resolveServiceBilling(settings, service)`: đọc `settings.<service>.billing`, laundry thiếu cấu hình thì dùng mặc định laundry.
   - Bảng `service_payments` và `ServiceLedgerService`.

2. Bảng `service_payments`:

   | Cột | Ý nghĩa |
   |---|---|
   | `hotelId`, `targetType`, `targetId`, `targetCode` | đơn của dịch vụ nào (`laundry_order`, sau này `transport_request`…) |
   | `roomNumber` | phòng (dùng cho khoản ghi phòng) |
   | `kind` | `payment`, `refund`, `adjustment`, `room_charge`, `room_settlement`, `room_charge_void` |
   | `amount` | số có dấu: thu/ghi phòng/điều chỉnh giảm nợ là dương, hoàn/huỷ ghi phòng là âm |
   | `method` | `cash`, `bank_transfer`, `card`, `qr`, `room`, `other` |
   | `reference` | mã giao dịch ngân hàng; một mã QR chỉ ghi một lần (unique theo khách sạn) |
   | `note`, `actor`, `metadata`, `createdAt` | lý do, người làm, ngày ghi (báo cáo theo ngày này) |

   Không sửa/xoá dòng cũ: sai thì ghi thêm dòng âm.

3. Từ sổ tính ra số của đơn:
   - Tiền đã thu = payment + room_settlement + refund.
   - Đang ghi phòng = room_charge − room_settlement − room_charge_void.
   - Đã phủ = tiền đã thu + đang ghi phòng + điều chỉnh.
   - Phải trả = tổng đơn (đơn huỷ: 0); còn thiếu = phải trả − đã phủ; thừa nếu âm.
   - Trạng thái thanh toán:
     - đơn huỷ: còn tiền → `refund_due` (cần hoàn), đã hoàn hết → `refunded`, chưa từng thu → `voided`;
     - chưa phủ gì: `refunded` nếu đã hoàn, ngược lại `unpaid`;
     - còn thiếu → `partial`;
     - đủ: còn khoản ghi phòng → `room_charged`, không → `paid`.
   - Order lưu lại `paidTotal`, `roomChargeOpen`, `adjustmentTotal`, `paymentStatus` sau mỗi lần ghi (cùng transaction có khoá dòng order). Không còn API đặt cờ tự do (C2).

4. Thao tác (admin, quyền `miniapp:laundry:payment:update`):
   - Thu tiền: mặc định số còn thiếu; không cho thu quá số còn thiếu (`PAYMENT_EXCEEDS_BALANCE`).
   - Hoàn tiền: bắt buộc lý do; không quá số đã thu; huỷ đúng một khoản thu nhập nhầm (`voidPaymentId`); vượt `billing.refundApprovalThreshold` (mặc định 500 000) mà không có quyền `billing:refund:approve` → `REFUND_NEEDS_MANAGER_APPROVAL`.
   - Ghi vào phòng: số còn thiếu; đơn phải có phòng đã xác thực hoặc staff tick "đã xác nhận khách ở phòng này" (ghi `roomVerifiedBy`); tổng khoản đang mở của phòng (mọi dịch vụ) không vượt `billing.roomCharge.limitPerRoom` (mặc định 5 000 000, 0 = không giới hạn); tắt được bằng `billing.roomCharge.enabled`.
   - Huỷ ghi phòng: bắt buộc lý do.
   - Huỷ đơn khi đã thu hoặc đang ghi phòng → `LAUNDRY_ORDER_HAS_PAYMENT` (phải hoàn/huỷ ghi phòng trước).

5. Khách chọn "ghi vào phòng" lúc đặt (chỉ hiện khi key gắn phòng): lưu `paymentPreference`, staff thấy nhãn và bấm ghi phòng lúc trả đồ. Tự ghi phòng khi trả đồ để sau.

6. Màn "Khoản ghi phòng" (admin, quyền `billing:read`; thu bằng `billing:room_charge:settle`): danh sách phòng có khoản mở, chi tiết từng đơn; thu một lần cho cả phòng (ghi `room_settlement` cho từng đơn, chọn phương thức). Lễ tân có hai quyền này.

7. VietQR laundry:
   - Mã QR theo số còn thiếu, không theo tổng.
   - Webhook ghi đúng số tiền về vào sổ (như restaurant, Q28): thiếu → `partial`, thừa → hiện tiền thừa, lệch trong tolerance → ghi điều chỉnh phần thiếu. Đơn đã huỷ mà tiền về → ghi vào sổ, đơn thành `refund_due`, giao dịch chờ tra soát.
   - Xác nhận tay giao dịch: tiền chưa vào sổ thì ghi; thiếu phải chọn "chấp nhận thiếu" (ghi điều chỉnh).

8. Thuế/phí laundry: `settings.laundry.billing` (cùng dạng restaurant). Chụp vào order (`billingSnapshot`), tách `serviceChargeTotal`, `vatTotal`, `roundingTotal`. Tổng = (tiền món + phụ phí nhanh) qua `computeBill`. Order cũ không tính lại.

9. Báo cáo laundry đọc từ sổ theo ngày ghi, giờ khách sạn: đã thu (theo phương thức), đã hoàn, điều chỉnh, đang ghi phòng, còn phải thu, VAT/phí phục vụ.

10. Chuyển dữ liệu cũ (chạy lúc khởi động, chạy lại không tạo trùng): order `paid` chưa có dòng sổ → một dòng `payment` bằng tổng (ngày = `paidAt`); `refunded` → thêm dòng `refund` cùng số; đánh dấu `metadata.migratedFrom = 'payment_status_flag'`.

Tiến độ 2b (đã code, chưa chạy gateway thật):

| Phần | Trạng thái |
|---|---|
| Lib `@app/billing`: bộ tính chung, bảng `service_payments`, `ServiceLedgerService`, chính sách `settings.billing` | xong |
| Restaurant dùng bộ tính chung qua re-export, test cũ vẫn qua | xong |
| Laundry: thuế/phí chụp vào order, thu/hoàn/điều chỉnh/ghi phòng/huỷ ghi phòng/thu lúc checkout qua sổ, trạng thái tính từ sổ | xong |
| Bỏ API đặt cờ `PATCH orders/:id/payment-status` (C2) | xong |
| Webhook + xác nhận tay VietQR ghi vào sổ; QR theo số còn thiếu; đơn huỷ có tiền về → `refund_due` | xong |
| Quyền `billing:read`, `billing:room_charge:settle` (lễ tân, quản trị), `billing:refund:approve` (quản trị) | xong |
| Admin: trang Giặt là (thu/hoàn/ghi phòng, xem sổ, báo cáo mới), trang Khoản ghi phòng, cài đặt thuế laundry + chính sách thu tiền | xong |
| Mini-app: tạm tính VAT/phí, chọn ghi vào phòng (thiết bị gắn phòng), nhãn thanh toán | xong |
| Chuyển dữ liệu cũ (chạy khi gateway khởi động) | xong, chưa chạy trên DB thật |

Để lại:
- Tự ghi phòng khi trả đồ theo lựa chọn của khách: hiện staff bấm.
- Duyệt hoàn tiền dạng hàng chờ (staff gửi, quản lý duyệt): hiện vượt ngưỡng thì quản lý tự làm.
- Kiểm hạn mức phòng chưa khoá theo phòng: hai lần ghi phòng đồng thời có thể vượt nhẹ hạn mức.
- Staff app chưa có thao tác thu tiền laundry (chỉ admin web).
- Gộp `dining_payments` của restaurant vào sổ chung.

**2c. Kiểm đồ, tình trạng đồ, bồi thường** (B1, Q32, Q38)
- Màn kiểm đồ cho staff:
  - sửa số lượng, loại giặt, cân kg;
  - ghi tình trạng từng món (bẩn, rách, phai màu…) kèm ảnh, dùng lại phần upload ảnh của maintenance/lost-found.
- Tính lại tiền theo Q32:
  - Lúc đặt, khách đồng ý một phạm vi tự điều chỉnh (settings: % và/hoặc số tiền; mặc định 10%).
  - Tiền giảm, hoặc tăng trong phạm vi: tự cập nhật và báo khách.
  - Vượt phạm vi: order sang `awaiting_guest`, khách xác nhận trên tablet/mini-app.
  - Khách không phản hồi sau N phút thì báo staff gọi khách.
- Biên bản sự cố (hư hỏng/thất lạc) gắn với order và từng món, có trạng thái xử lý.
- Bồi thường ghi vào sổ thành dòng điều chỉnh/hoàn; mức trần bồi thường theo settings (ví dụ bội số giá giặt món đó).

Thiết kế chi tiết 2c (23/12/2026). Cân kg để sang 2d cùng giá theo kg.

1. Phạm vi tự điều chỉnh giá (Q32):
   - Settings `laundry.priceAdjust = { percent: 10, amount: 0 }`. Có cả hai thì lấy mức nhỏ hơn (chặt hơn cho khách); 0 = không dùng.
   - Lúc đặt, mini-app hiện ô "Đồng ý để khách sạn tự điều chỉnh giá trong phạm vi …" (mặc định tick). Chụp vào order `metadata.priceAdjustConsent = { accepted, percent, amount }`. Không đồng ý → mọi lần tăng giá đều phải xác nhận.
   - Mốc so sánh là tổng lúc đặt (`metadata.declaredTotal`), không phải tổng sau lần sửa trước, để staff không tăng dần nhiều lần vượt phạm vi.

2. Kiểm đồ (staff/admin, quyền `miniapp:laundry:status:update`):
   - Gửi danh sách dòng sau khi kiểm: sửa số lượng (0 = khách không gửi món này), đổi loại giặt (chọn giá khác của cùng món), thêm món khách quên khai.
   - Mỗi dòng có tình trạng: nhãn (`stain`, `torn`, `faded`, `missing_button`, `shrunk`, `other`), ghi chú, ảnh (Cloudinary, thư mục laundry).
   - Chỉ làm được khi order ở `submitted`, `accepted`, `awaiting_guest` hoặc `inspected` (chưa giặt).
   - Dòng giữ số lượng/giá khách khai (`metadata.declared`) để so sánh và tra cứu sau.
   - Tính lại: tiền món, phụ phí giặt nhanh (theo % đã chụp), phí/thuế (theo `billingSnapshot`).
   - Kết quả:
     - tổng mới ≤ tổng lúc đặt + phạm vi → áp dụng ngay, order sang `inspected`, ghi log, báo khách trên mini-app (dòng "Giá đã điều chỉnh sau kiểm đồ");
     - vượt phạm vi → lưu đề xuất (`pendingRevision`), order sang `awaiting_guest`; tình trạng/ảnh của món đã có vẫn lưu ngay (là bằng chứng), số lượng/giá chờ khách.
   - Đã thu tiền trước: tiền giảm thì đơn hiện tiền thừa (staff hoàn qua sổ), tiền tăng thì đơn thành `partial`.

3. Trạng thái `awaiting_guest`:
   - Chỉ vào được qua bước kiểm đồ. Từ đây staff chỉ huỷ được; sang `inspected` khi khách đồng ý, hoặc staff gửi bản kiểm đồ mới nằm trong phạm vi.
   - Khách (guest token / key gắn phòng) xem đề xuất và bấm Đồng ý hoặc Không đồng ý.
   - Không đồng ý → order giữ `awaiting_guest`, ghi `rejectedAt`, báo staff (ưu tiên cao) để gọi khách: staff sửa lại hoặc huỷ order.
   - Quá `laundry.schedule.guestConfirmMinutes` (mặc định 30) chưa trả lời → cron báo staff gọi khách (một lần).

4. Biên bản sự cố (bảng `laundry_incidents`):
   - Gắn với order và (tuỳ chọn) một dòng; loại `damaged`, `lost`, `stain_remaining`, `shrunk`, `faded`, `other`; mô tả, ảnh, số món bị ảnh hưởng.
   - Trạng thái: `open` → `investigating` → `resolved` (có hoặc không bồi thường) / `dismissed`.
   - Tạo được ở mọi trạng thái order trừ đã huỷ; báo bộ phận (ưu tiên cao).

5. Bồi thường:
   - Hai cách: `waive` (giảm tiền phải trả, ghi dòng `adjustment`) hoặc `payout` (trả tiền cho khách, dòng mới `compensation`, số âm, không tính vào doanh thu giặt).
   - Trần: `laundry.compensation.maxMultiple` (mặc định 10) × đơn giá giặt của món × số món bị ảnh hưởng; sự cố không gắn món thì × tiền món của cả order. Vượt trần hoặc vượt ngưỡng hoàn tiền (`billing.refundApprovalThreshold`) → chỉ người có quyền `billing:refund:approve`.
   - Giải quyết sự cố có bồi thường thì ghi dòng sổ trong cùng transaction, lưu `servicePaymentId` vào biên bản.
   - Báo cáo tách riêng khoản bồi thường đã chi.

6. Giao diện:
   - Admin (trang Giặt là): nút "Kiểm đồ" mở bảng sửa dòng + tình trạng + ảnh; tab sự cố (danh sách, tạo, giải quyết, bồi thường); cài đặt phạm vi điều chỉnh, thời gian chờ khách, trần bồi thường.
   - Staff web: nút "Kiểm đồ" trên thẻ order giặt là (sửa số lượng/loại giặt, tình trạng, chụp ảnh), báo sự cố.
   - Mini-app: ô đồng ý phạm vi lúc đặt; hiện đề xuất giá mới với nút Đồng ý / Không đồng ý; hiện tình trạng đồ lúc nhận.
   - Staff mobile: để sau (dùng staff web).

Tiến độ 2c (23/12/2026, nhánh `feat/laundry-2c`, đã code, chưa chạy gateway thật):

| Phần | Trạng thái |
|---|---|
| Trạng thái `awaiting_guest` (chỉ hệ thống đặt; staff chỉ huỷ được), SLA, sự kiện thông báo mới | xong |
| Settings `priceAdjust`, `compensation.maxMultiple`, `schedule.guestConfirmMinutes`; chụp `declaredTotal` + `priceAdjustConsent` lúc đặt | xong |
| `LaundryInspectionService`: kiểm đồ (sửa số lượng/loại giặt/thêm món, tình trạng + ảnh), áp dụng ngay hoặc chờ khách, khách đồng ý/không đồng ý | xong |
| Bảng `laundry_incidents`, giải quyết sự cố có bồi thường `waive` (dòng `adjustment`) / `payout` (dòng `compensation`), trần + ngưỡng quản lý | xong |
| Cron báo khách chưa xác nhận giá quá hạn (một lần/đề xuất) | xong |
| Route admin (`orders/:id/inspection`, `media/upload`, `incidents`…), staff (`/v1/staff/me/laundry/...`), khách (`orders/:id/revision/accept|reject`) | xong |
| Báo cáo: `money.compensationPaid`; tiền bồi thường trừ vào thực thu theo phương thức (đối soát két), không trừ doanh thu | xong |
| Admin: nút Kiểm đồ / Báo sự cố trên tab Orders, tab Sự cố, cài đặt kiểm đồ & bồi thường, nhãn sự kiện | xong |
| Staff web: panel Kiểm đồ / Báo sự cố (chụp ảnh) dưới thẻ order giặt là | xong |
| Mini-app: ô đồng ý điều chỉnh giá, thẻ giá mới với nút Đồng ý / Chưa đồng ý, tình trạng đồ lúc nhận, dòng "giá đã điều chỉnh"; ẩn QR khi đang chờ xác nhận | xong |
| Nhãn `awaiting_guest` ở tablet, staff mobile | xong |
| Test: hàm thuần, kiểm đồ trong/ngoài phạm vi, đồng ý/từ chối, bồi thường (trần, ngưỡng), cron | xong |

Để lại:
- Staff mobile chưa có màn kiểm đồ / báo sự cố (dùng staff web).
- Tablet chưa có nút xác nhận giá ngay trên màn chính: khách mở mini-app giặt là để trả lời.
- Báo khách (push/tablet) khi giá đổi trong phạm vi: hiện chỉ hiện trên mini-app lúc khách mở.
- Ảnh tình trạng lưu URL Cloudinary công khai (giống maintenance/lost-found); chưa dùng URL ký có hạn.
- Chưa có báo cáo riêng theo sự cố (tỷ lệ hư hỏng theo món/nhân viên).

**2d. Tính theo kg và khách ngoài** (Q31, Q39)
- Giá có đơn vị `per_item` hoặc `per_kg`, mặc định `per_item`.
- Gói theo kg: khách đặt với số kg ước tính; số kg thật được cân ở bước kiểm đồ (cùng luật Q32).
- Khách ngoài (Q39), mặc định tắt:
  - khi bật, không bắt buộc số phòng nhưng bắt buộc số điện thoại;
  - không được ghi vào phòng, chỉ thu khi trả đồ;
  - lối vào là QR công khai đã ký (giống QR bàn) cấp token chỉ có scope laundry.

Thiết kế chi tiết 2d (23/12/2026):

1. Đơn vị giá (Q31):
   - Bảng giá thêm cột `unit` (`per_item` mặc định, `per_kg`) và `minWeightKg` (số kg tối thiểu tính tiền, tuỳ chọn, ví dụ gói "giặt sấy theo kg, tối thiểu 3 kg").
   - Dòng order thêm cột `weightKg` (số, 1 chữ số thập phân). Không đổi kiểu cột `quantity` (đổi kiểu cột qua synchronize có thể xoá dữ liệu).
   - Dòng theo kg: `quantity` = số túi (mặc định 1), `weightKg` = số kg. Tiền dòng = max(`weightKg`, `minWeightKg`) × đơn giá. Dòng theo món giữ nguyên: số món × đơn giá.
   - Số kg nhận 0,1–100, làm tròn 0,1 kg. Dòng theo kg thiếu số kg thì từ chối (`LAUNDRY_WEIGHT_REQUIRED`).
   - Ảnh chụp giá trong dòng (`itemSnapshot`) có thêm `unit`, `minWeightKg`, để đổi bảng giá sau không ảnh hưởng order cũ.
   - Phụ phí nhanh, phí phục vụ/VAT, hạn trả: không đổi, tính trên tiền món như cũ.

2. Đặt theo kg và cân thật:
   - Khách đặt gói theo kg với số kg ước tính (mini-app có bước 0,5 kg, gợi ý "1 túi giặt khoảng 3–5 kg").
   - Bước kiểm đồ (2c) nhận thêm `weightKg` thật cho dòng theo kg; số kg khách khai lưu ở `metadata.declared.weightKg`.
   - Tiền thay đổi theo cân thật dùng cùng luật Q32: trong phạm vi khách đồng ý thì áp dụng ngay, vượt thì chờ khách xác nhận.
   - Đổi sang giá khác đơn vị (theo món ↔ theo kg) lúc kiểm đồ được, nhưng đổi sang theo kg thì phải nhập số kg.
   - Báo cáo "loại đồ giặt nhiều" thêm tổng số kg.

3. Khách ngoài (Q39), mặc định tắt:
   - Settings `laundry.externalGuests = { enabled: false, qrVersion: 1, maxOpenOrdersPerPhone: 3 }`.
   - Một QR công khai cho cả khách sạn (đặt ở quầy, sảnh, nhà hàng): chỉ chứa `hotelId + v + sig`, chữ ký HMAC, không chứa API key. Đổi QR (tăng `qrVersion`) thì mọi QR đã in hết hiệu lực.
   - Mini-app mở bằng QR gọi `POST /v1/laundry/public-sessions` (công khai, giới hạn 20 lần/phút/IP) để đổi lấy token 30 phút, loại `laundry_public_qr`, chỉ có scope `miniapp:laundry:create/read`. Khách sạn tắt khách ngoài thì không cấp token.
   - Đặt bằng token này:
     - bắt buộc tên và số điện thoại (8–15 chữ số, có thể có `+`);
     - bỏ số phòng client gửi, không ghi vào phòng;
     - đánh dấu `metadata.externalGuest = true`;
     - tối đa `maxOpenOrdersPerPhone` order chưa xong cho một số điện thoại (chống spam);
     - khung giờ trong mini-app hiện là "giờ mang đồ tới quầy".
   - Xem/huỷ/thanh toán chỉ bằng guest token của từng order (token QR dùng chung nên không bao giờ cho xem order theo nguồn).
   - Admin: bật/tắt và giới hạn trong cài đặt giặt là; trang Giặt là có thẻ "QR khách ngoài" (xem, tải ảnh QR, đổi QR). Staff/admin thấy nhãn "Khách ngoài" trên order.
   - URL mini-app cho QR lấy từ `NEXT_PUBLIC_LAUNDRY_URL` (giống `NEXT_PUBLIC_FOOD_ORDER_URL`).

Tiến độ 2d (23/12/2026, nhánh `feat/laundry-2d`, đã code, chưa chạy gateway thật):

| Phần | Trạng thái |
|---|---|
| Cột `unit`, `minWeightKg` (bảng giá), `weightKg` (dòng order); tính tiền theo kg với kg tối thiểu; chụp đơn vị vào dòng | xong |
| Đặt theo kg (bắt buộc số kg), cân thật lúc kiểm đồ theo luật Q32, giữ số kg khách khai | xong |
| Báo cáo loại đồ thêm tổng số kg; order lưu tổng kg ở `metadata.weightKg` | xong |
| Settings `externalGuests` (mặc định tắt), QR công khai ký HMAC theo khách sạn + version, `POST /v1/laundry/public-sessions` (giới hạn 20/phút/IP), token 30 phút chỉ scope laundry | xong |
| Đặt bằng QR khách ngoài: bắt buộc tên + số điện thoại, bỏ số phòng, không ghi phòng, giới hạn order đang mở theo số điện thoại, không lưu nguồn chung | xong |
| Admin: đơn vị/kg tối thiểu ở bảng giá, ô số kg khi kiểm đồ, thẻ QR khách ngoài (xem/tải/đổi), cài đặt bật khách ngoài, nhãn "Khách ngoài" và số kg | xong |
| Route lưu settings chung bỏ qua `externalGuests.qrVersion` (chỉ đổi qua nút Đổi QR), để trang cài đặt mở từ trước không làm QR cũ dùng lại được | xong |
| Staff web: ô số kg khi kiểm đồ, nhãn khách ngoài + số điện thoại, số kg | xong |
| Mini-app: giá "/kg", chọn số kg ước tính (bước 0,5 kg), mở bằng QR khách ngoài (tự đổi lại token khi hết hạn), form bắt buộc tên + điện thoại, màn báo QR hỏng/khách sạn tắt | xong |
| Test: tính tiền theo kg, đặt theo kg, cân thật trong/ngoài phạm vi, chữ ký QR, settings, số điện thoại | xong |

Cấu hình khi triển khai:
- Admin cần `NEXT_PUBLIC_LAUNDRY_URL` (URL mini-app giặt là) để in QR khách ngoài.
- Backend có thể đặt `LAUNDRY_QR_SECRET` riêng; không đặt thì dùng chung khoá với QR bàn / guest token.

Để lại:
- Khách ngoài chưa có xác thực số điện thoại (OTP): hiện chỉ giới hạn số order đang mở theo số điện thoại và giới hạn tần suất mở phiên.
- Lịch sử order của khách ngoài lưu trên trình duyệt của khách (giống khách trong phòng); đổi máy thì phải nhờ lễ tân tra mã order.
- Giá theo kg chưa có bậc giá (ví dụ trên 10 kg giảm giá).
- Staff mobile chưa có màn kiểm đồ (dùng staff web).

### Đợt 3 – Giao diện và test

- Mini-app:
  - vi + en;
  - chọn khung giờ lấy đồ, bật giặt nhanh, đồng ý phạm vi tự điều chỉnh;
  - xác nhận giá mới (Q32);
  - ô phòng khoá khi gắn tablet;
  - QR tự vẽ từ `qrPayload`, báo lỗi rõ.
- Admin: settings giờ/giặt nhanh/phạm vi điều chỉnh/phí thuế, tra soát chuyển thiếu/thừa, biên bản sự cố, báo cáo từ sổ.
- Staff web/mobile:
  - trạng thái chỉ đi tiến;
  - màn kiểm đồ có ảnh;
  - thu tiền hoặc ghi vào phòng khi trả đồ;
  - lễ tân xem khoản còn mở theo phòng.
- Test cho service, controller và webhook ở mỗi phần.

## Câu hỏi cho anh/chị

| # | Câu hỏi | Vì sao cần | Đề xuất |
|---|---|---|---|
| Q31 | Tính tiền theo **từng món** (hiện tại) hay có cả **theo kg** (phổ biến ở khách sạn nhỏ/khách lưu trú dài)? | Quyết định mô hình giá và màn kiểm đồ. | Theo món là chính; thêm "gói theo kg" nếu khách sạn cần. |
| Q32 | Khi staff kiểm đồ thấy khác khai báo (thiếu/thừa món, đổi sang giặt khô), **khách có phải xác nhận lại giá** không? | Tránh tranh chấp khi trả đồ. | Chênh ≤ ngưỡng (ví dụ 10%) thì tự cập nhật và báo khách; vượt ngưỡng thì chờ khách xác nhận trên tablet. |
| Q33 | **Giặt nhanh** tính thế nào: phụ phí % trên giá thường, giá riêng từng món, hay một loại dịch vụ riêng? Trả trong bao lâu? | Hiện đang có hai cách chồng nhau (B4). | Phụ phí % cấu hình theo khách sạn (ví dụ +50%), cam kết trả trong N giờ. |
| Q34 | **Giờ lấy/trả đồ:** có khung giờ cố định và giờ chốt không (ví dụ gửi trước 9h trả trong ngày)? | Để tính hạn trả và SLA. | Có giờ chốt và thời gian xử lý chuẩn/nhanh trong settings; khách chọn giờ lấy đồ. |
| Q35 | **Thanh toán trước khi có PMS:** thu khi trả đồ (tiền mặt/thẻ/QR) hay ghi sổ chờ checkout? Có làm **sổ thanh toán chung** (ledger) cho laundry, transport… để sau đổ vào folio PMS không? | Giặt là phần lớn tính vào phòng; PMS chưa có. | Làm ledger chung ngay (như `dining_payments`); tạm thời thu khi trả đồ, "ghi nợ phòng" để PMS. |
| Q36 | Laundry có **phí phục vụ / VAT** không? Dùng chung cấu hình với nhà hàng hay riêng? | C3. | Cấu hình riêng theo từng module, cùng cách tính với Q29. |
| Q37 | **Bỏ dịch vụ "Giặt là" trong Service Registry**, chỉ giữ mini-app? | Hai lối vào trùng (B7). | Bỏ form, trigger "giặt là" mở mini-app. |
| Q38 | **Đồ hư hỏng / thất lạc:** có cần ghi tình trạng và ảnh lúc nhận, và quy trình bồi thường không? | Rủi ro tranh chấp lớn nhất của giặt là. | Có ghi tình trạng + ảnh ở bước kiểm đồ; bồi thường xử lý tay, ghi vào ledger dạng điều chỉnh. |
| Q39 | Khách **không lưu trú** (khách ngoài, khách nhà hàng) có dùng giặt là không? | Ảnh hưởng A1/A2 và cách thanh toán. | Không, chỉ khách đang ở phòng. |

### Quyết định Q31–Q39 (2026-12-22)

| # | Quyết định | Cách hiểu khi làm |
|---|---|---|
| Q31 | Hỗ trợ cả theo món và theo kg, mặc định theo món. | Giá có đơn vị `per_item`/`per_kg`. Số kg thật cân ở bước kiểm đồ. Làm ở 2d. |
| Q32 | Trong phạm vi khách đã đồng ý thì tự cập nhật; vượt phạm vi thì khách xác nhận lại. | Phạm vi = % và/hoặc số tiền trong settings (mặc định 10%), khách tick đồng ý lúc đặt. Tiền giảm luôn tự cập nhật. Vượt phạm vi → `awaiting_guest`. |
| Q33 | Giặt nhanh: phụ phí, mặc định +50%, trả trong 4–6 giờ, cấu hình được. | Cờ `express` cấp order. Bỏ `serviceType = 'express'` và `expressPrice` từng giá (chuyển dữ liệu cũ). Thời gian trả nhanh trong settings (mặc định 4 giờ, tối đa 6). |
| Q34 | Có giờ chốt và khung giờ, theo khách sạn và loại dịch vụ. | Settings: khung giờ lấy đồ, giờ chốt, thời gian xử lý thường/nhanh theo loại giặt. Backend tính hạn trả. |
| Q35 | Sổ giao dịch dịch vụ dùng chung; thu khi trả đồ hoặc lúc checkout. | Chưa có PMS: "ghi vào phòng" là khoản còn mở theo số phòng, lễ tân thu lúc checkout. Có PMS thì đẩy vào folio theo lượt lưu trú. |
| Q36 | Dùng chung bộ tính phí/thuế, cấu hình riêng từng dịch vụ. | Tách logic phí phục vụ/VAT của restaurant thành module chung. |
| Q37 | Giữ Giặt là trong Service Registry, mở thẳng mini-app. | Một quy trình duy nhất là order laundry; không tạo service submission cho giặt là nữa. |
| Q38 | Có ghi tình trạng, ảnh, biên bản sự cố và quy trình bồi thường. | Làm ở 2c; bồi thường là dòng điều chỉnh/hoàn trong sổ, có trần trong settings. |
| Q39 | Hỗ trợ khách ngoài, bật/tắt theo khách sạn, mặc định tắt. | Khi bật: bắt buộc số điện thoại, không ghi vào phòng, vào qua QR công khai đã ký. |
