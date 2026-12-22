# Food Order Module

Module `restaurant` là nền cho đặt món theo bàn, đặt món từ tablet, room-service và online ordering.

## Product flow hiện tại

Food-order tách rõ:

- `DiningSession`: bill/phiên ăn tổng của bàn/phòng/khách.
- `FoodOrder`: ticket/lần gọi món trong một bill session.
- `FoodOrderItem`: dòng món của từng ticket.
- `DiningPayment`: từng lần thanh toán vào bill session.
- `DiningSessionEvent`: audit của toàn phiên bill.

Khách có thể gọi món nhiều lần trong cùng một bill:

```txt
DiningSession DS-001
├─ FoodOrder #1: phở, nước cam
├─ FoodOrder #2: cà phê, bánh
└─ FoodOrder #3: gọi thêm topping
```

- Bếp/bar xử lý theo từng `FoodOrder`.
- Thu ngân/in hóa đơn/thanh toán xử lý theo `DiningSession`.
- Khi bill chưa hoàn tất, order mới được gộp vào dining session đang mở nếu:
  - app gửi `X-Guest-Token` của bill đó (token trả về lúc tạo order đầu tiên); hoặc
  - cùng bàn (tạm thời, cho tới khi có phiên bàn theo Q25/T2); hoặc
  - cùng phòng **lấy từ key gắn phòng**. Số phòng do khách tự nhập (Q26) luôn tạo bill riêng, đánh dấu `roomVerified = false`.
- Backend không nhận `metadata.diningSessionId` từ client.
- Khi dining session đã `completed/cancelled`, order mới tạo session mới.

## Entity chính

- `FoodCategory`: danh mục món.
- `FoodItem`: món lẻ hoặc combo.
- `FoodMenu`: menu theo ngữ cảnh/thời gian.
- `FoodMenuEntry`: món/combo nằm trong menu, có thể override giá/tag.
- `RestaurantTable`: bàn/khu vực/mã QR.
- `FoodOrder`: ticket gọi món.
- `FoodOrderItem`: từng dòng món, có `itemSnapshot`.
- `FoodOrderStatusLog`: lịch sử đổi trạng thái order.
- `DiningSession`: phiên bill tổng.
- `DiningPayment`: thanh toán một phần/toàn bộ bill.
- `DiningSessionEvent`: timeline/audit cấp bill.

## Admin `/restaurant`

Admin hiện hỗ trợ:

- CRUD danh mục món.
- CRUD món lẻ/combo, ảnh/video/detail/giá/tag/bestseller/available.
- Ảnh/video của món là danh sách nhiều media; admin upload/xóa qua Cloudinary, URL và `publicId` lưu trong `food_items.media`.
- Cấu hình size/topping/options bằng form trực quan.
- Combo là tập hợp món lẻ + giá khuyến mãi, không chỉ là món có nhãn `combo`.
- Cảnh báo combo có món con đang hết hàng.
- Menu theo ngày/giờ, menu có món được gán và có thể override giá/tag.
- Voucher/Promotion Rules cho food-order: cấu hình mã, tên, bật/tắt, auto-apply, loại giảm `%` hoặc số tiền, đơn tối thiểu, giảm tối đa, thời gian/ngày/giờ áp dụng.
- Bàn/QR theo hotel/tableCode.
- Orders, bếp, bar: hiển thị món/options/ghi chú món ngay trong bảng.
- Gom order cùng bill bằng vùng hiển thị chung, thanh toán/in bill theo bill.
- Timeline/audit order và bill.
- Payment method dạng dropdown.
- Báo cáo theo món/khoảng thời gian, sort số lượng bán, gán/gỡ bestseller.

## Food-order app

App `hospitality-food-order` hỗ trợ:

- Mở qua QR bàn hoặc từ tablet bằng runtime context.
- Chọn ngôn ngữ Việt/Anh.
- Xem menu đang mở theo lịch.
- Chọn nhiều menu trong cùng giỏ.
- Chọn món/combo, size, topping, options.
- Món hết hàng vẫn hiển thị nhưng khóa nút thêm.
- Giữ tên khách/SĐT trong phiên khi gọi thêm món.
- Hiển thị `Order của bạn` dưới lớp món đang xem để không che thao tác order mới.
- Tự refresh trạng thái.
- Cho phép hủy order khi còn trạng thái cho phép.
- Ẩn/đóng order đã hoàn tất khỏi phần đang mở.

## Mini App Protocol

Food-order đã bám Mini App Protocol chung:

- Nhận context qua query: `apiUrl`, `miniAppToken`, `hotelId`, `sessionId`, `lang`, `roomNumber`, `tableCode`, `source`, `sourceTabletLabel`.
- QR bàn (T2): `hotelId`, `tableCode`, `v`, `sig`; app gọi `POST /v1/restaurant/table-sessions` lấy token bàn trước request đầu tiên. `apiKey`/`xApiKey`/`key` chỉ còn cho QR cũ và đặt online.
- Mở từ tablet: tablet **không gắn API key lên URL**, chỉ truyền `miniAppToken`. Không xin được token thì tablet báo lỗi và không mở app.
- Mini-app token sống 15 phút. App tự làm mới mỗi 10 phút và khi gặp 401 bằng cách gọi lại `POST /v1/hotel/mini-apps/:appKey/session-token` với chính token đang có.
- Token chỉ mang scope của đúng mini-app; phòng/bàn trong token lấy từ API key, client không gửi `context` được.
- Key gắn phòng/bàn: app hiển thị phòng/bàn của key và khoá ô nhập; backend cũng luôn dùng vị trí của key.
- Gửi `postMessage` về tablet với `miniapp.ready`, `food_order.submitted`, `food_order.cancelled`, `miniapp.error`.
- Các event submit/cancel kèm `orderId`, `orderCode`, `diningSessionId`, `tableCode`, `roomNumber`, `total`, `currency` nếu có.
- VietQR/payment vẫn refresh trong app nhưng không bắn event lặp mỗi lần polling để tránh tablet refresh activity quá ồn.

## Menu theo ngày/giờ

`FoodMenu.schedule` dùng cho menu đang áp dụng:

```json
{
  "days": ["mon", "tue", "wed", "thu", "fri"],
  "timeWindows": [{ "from": "06:30", "to": "10:00" }]
}
```

- Trống `days` nghĩa là mọi ngày.
- Trống `timeWindows` nghĩa là mọi giờ.
- `serviceWindow` cũ vẫn giữ làm fallback hiển thị nếu có.

Voice-bot khi hỏi menu:

- Hỏi `menu hôm nay`: lấy món trong các menu bật, đúng ngày, gồm menu có time và menu chung.
- Hỏi bữa sáng/trưa/tối: lấy menu giao với khung bữa tương ứng và menu chung.
- Nếu Restaurant API có dữ liệu phù hợp thì không dùng RAG menu/food/restaurant cùng lúc.

Khung bữa mặc định:

- Sáng/breakfast: `05:00-10:30`
- Trưa/lunch: `10:30-14:30`
- Tối/dinner: `17:30-22:00`

Có thể override bằng `hotel.settings.restaurantMealPeriods`.

## Size, topping và options

Size/topping áp dụng cho mọi loại món, không chỉ bar.

Admin nhập bằng form trực quan:

- Size: key/value, label VI/EN, price delta, default.
- Topping: key/value, label VI/EN, price delta.
- Nhóm option nâng cao: dùng khi cần lựa chọn đặc biệt ngoài size/topping, nhưng vẫn nên nhập bằng field thay vì bắt admin viết JSON thô.

Backend tính lại giá dựa trên món + option price delta và lưu vào snapshot. `priceOverride` chỉ lấy từ menu đang bật và đang trong giờ. Hiện chưa kiểm nhóm option `required`, và nhóm `single` vẫn nhận nhiều giá trị (đợt 2).

## Snapshot và bảo toàn lịch sử

Order không phụ thuộc dữ liệu sống của món/menu khi xem lại lịch sử.

Snapshot lưu:

- Tên/mô tả/category món.
- Giá tại thời điểm đặt.
- Media.
- Options đã chọn.
- Tags.
- Chi tiết combo.
- Menu/menu-entry snapshot nếu món được đặt từ menu có override.

Nếu món/menu từng xuất hiện trong order, thao tác xóa nên archive/ẩn thay vì xóa vật lý.

`FoodItem.available=false` dùng cho hết hàng tạm thời, không phải archive.

## Trạng thái phục vụ và thanh toán

Trạng thái phục vụ:

```txt
submitted -> accepted -> preparing -> ready -> served -> completed
                         └────────────────────────────> cancelled
```

`completed` và `cancelled` là trạng thái cuối.

Quy tắc chuyển (C7, đợt 2):
- Chỉ đi tới theo thứ tự trên (được bỏ bước, ví dụ `submitted → ready`), không quay lui → `400 INVALID_ORDER_STATUS_TRANSITION`.
- `cancelled` được từ mọi trạng thái chưa kết thúc (khách chỉ huỷ được khi `draft`/`submitted`).
- Cập nhật có điều kiện theo trạng thái cũ trong transaction có khoá bill: hai người bấm cùng lúc thì người sau nhận `ORDER_STATUS_CONFLICT`.
- `completed` cần bill đã trả đủ (`ORDER_PAYMENT_REQUIRED`).
- Huỷ order thì hoàn lượt dùng và ngân sách promotion (một lần). Huỷ order của bill đã thu tiền làm bill thừa tiền: ghi sự kiện `bill.overpaid`, staff hoàn tiền trong chi tiết bill.

Thanh toán là field riêng `paymentStatus`:

```txt
unpaid -> partially_paid -> paid
          └──────────────> refunded / voided
```

- `paid` không phải trạng thái phục vụ cuối.
- Order/bill có thể đã thanh toán nhưng vẫn đang phục vụ.
- Muốn hoàn tất order/bill ở UI cần đảm bảo payment đã phù hợp.

Một nguồn sự thật cho thanh toán (C8, đợt 2):
- Tiền ghi ở **bill** (`dining_payments`); `paymentStatus` của order thuộc bill được tính lại từ bill.
- `PATCH orders/:id/payment-status` (admin và staff) trả `400 ORDER_PAYMENT_MANAGED_BY_BILL` cho order có bill; chỉ còn dùng cho order cũ không gắn bill.
- Mỗi dòng thanh toán có `kind`: `payment` (thu), `refund` (hoàn, số âm, bắt buộc lý do), `adjustment` (bỏ qua phần thiếu trong ngưỡng tolerance). `paidTotal = thu + điều chỉnh − hoàn`. Không sửa/xoá dòng cũ.
- Hoàn tiền: `POST dining-sessions/:id/refunds` với `amount` (không vượt số đã thu, `REFUND_EXCEEDS_PAID`) hoặc `voidPaymentId` (huỷ đúng một khoản, mỗi khoản một lần, `DINING_PAYMENT_ALREADY_VOIDED`).
- Bill hoàn hết tiền: `paymentStatus = refunded`.

## Phí phục vụ và VAT (Q29, đợt 2)

Cấu hình trong `hotel.settings.restaurant.billing` (admin: trang khách sạn, khối VietQR nhà hàng):

| Field | Ý nghĩa | Mặc định |
|---|---|---|
| `serviceChargePercent` | Phí phục vụ (%) | 0 |
| `vatPercent` | VAT (%) | 0 |
| `pricesIncludeVat` | Giá menu đã gồm VAT | `false` |
| `vatOnServiceCharge` | Tính VAT trên cả phí phục vụ | `true` |
| `roundingUnit` | Làm tròn tổng bill tới (ví dụ 1.000đ) | 0 = không làm tròn |

Tính ở cấp bill:
1. `net = subtotal − discount` (cộng các order chưa huỷ);
2. `serviceChargeTotal = net × serviceChargePercent`;
3. giá chưa gồm VAT: `vatTotal = (net + phí phục vụ nếu vatOnServiceCharge) × vatPercent`, cộng vào tổng; giá đã gồm VAT: `vatTotal` là phần VAT nằm trong giá, không cộng thêm;
4. làm tròn tổng, chênh lệch ghi ở `roundingTotal`.

Tỷ lệ được chụp vào `dining_sessions.billingSnapshot` khi bill được tạo: đổi settings chỉ áp dụng cho bill mới. Bill cũ không có snapshot thì không có phí. Từng order vẫn chỉ giữ `subtotal`/`discount` của nó. Tiền VND làm tròn tới đồng.

## Gọi món tại bàn (Q25/T2, đợt 3)

`hotel.settings.restaurant.tableOrderingMode`:

| Giá trị | Cách chạy |
|---|---|
| `confirm_first_order` (mặc định) | Khách quét QR tự mở bill. Order đầu tiên của bill ở trạng thái `draft` (Chờ xác nhận), chưa vào bếp và chưa tính vào bill. Staff bấm **Xác nhận order** (`draft → submitted`) thì bill được xác nhận, các order sau vào thẳng bếp. |
| `staff_open` | Staff bấm **Mở bàn** trước; chưa mở thì `400 TABLE_NOT_OPEN`. |
| `open` | Không cần xác nhận. |

QR bàn: `?hotelId=…&tableCode=…&v=<qrVersion>&sig=<HMAC>`, không chứa API key. Đổi QR ở admin (tab Bàn) để vô hiệu QR đã in. Token bàn sống 15 phút, làm mới được khi bàn còn `active` và QR chưa đổi.

API admin: `GET tables/:id/qr-link`, `POST tables/:id/rotate-qr`, `POST tables/:id/open`.

Staff app (màn **Bàn** và Hộp việc):
- `GET /v1/staff/me/restaurant/tables?hotelSlug=` – bảng bàn: bill đang mở, đã xác nhận chưa, tiền còn phải thu, số order `draft`, hoạt động cuối.
- `POST /v1/staff/me/restaurant/tables/:id/open` – Mở bàn / Xác nhận bàn.
- Order `draft` trong Hộp việc có nút **Xác nhận order** (`PATCH /v1/staff/me/food-orders/:id/status` với `submitted`).

Thu tiền tại bàn (staff app): `GET /v1/staff/me/restaurant/dining-sessions/:id` (bill), `GET …/:id/vietqr` (QR số còn lại), `POST …/:id/payments` (`cash`/`card`/`bank_transfer`/`other`, không vượt số còn phải trả), `POST …/:id/payments/:paymentId/void` (huỷ khoản nhập nhầm, bắt buộc `reason`).

Đóng bàn: `POST /v1/staff/me/restaurant/dining-sessions/:id/close` (bill phải đã thu đủ). Đóng bill thì order `draft` còn lại bị huỷ; huỷ bill thì mọi order chưa kết thúc bị huỷ, và bill đã thu tiền không huỷ được (`DINING_SESSION_HAS_PAYMENTS`, hoàn tiền trước).

Option món: nhóm có `required: true` (admin tick **Bắt buộc**) phải được chọn, mini-app kiểm trước khi gửi, backend trả `OPTION_REQUIRED` nếu thiếu.

Cảnh báo bàn mở quá lâu: `hotel.settings.restaurant.tableIdleWarnHours` (trống = 3 giờ, `0` = tắt, 1–48). Cron 5 phút gửi thông báo `dining_table.idle` cho bộ phận nhà hàng khi bill bàn còn mở mà không có order/thanh toán mới quá số giờ này; mỗi mốc hoạt động báo một lần, không tự đóng bill.

## Báo cáo (C9, đợt 2)

`GET /reports/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`:
- `from`/`to` hiểu theo ngày của khách sạn (`hotel.settings.timezone`), `to` tính hết ngày.
- `totalRevenue` = tiền thực thu trong kỳ từ `dining_payments` (thu − hoàn, không gồm điều chỉnh), theo thời điểm ghi tiền. Bill trả một phần cũng được tính phần đã thu.
- `payments`: `collected`, `refunded`, `adjustments`, `net`, `byMethod`.
- `billing`: các bill tạo trong kỳ (trừ bill huỷ): tiền món sau giảm giá, phí phục vụ, VAT, làm tròn, tổng bill.
- `itemSales`, `byStatus` vẫn tính từ order.

## Mini App Catalog và SLA

Food-order được khai báo trong Mini App Catalog với `appKey = food_order`.

Guest Inbox đọc `food_order.sla` để highlight:

- Order mới chưa nhận.
- Order đang chuẩn bị/giao quá lâu.
- Order đã served nhưng chưa thanh toán.

Không hardcode SLA food-order trong Guest Inbox nếu catalog đã có dữ liệu.

## API Admin

Base path:

```txt
/v1/admin/hotels/:slug/restaurant
```

Nhóm API chính:

- `GET/POST/PUT /categories`
- `GET/POST/PUT/PATCH /items`
- `POST /media/upload`, `POST /media/delete`
- `GET/POST/PUT /menus`
- `GET/PUT /menus/:id/entries`
- `GET/POST/PUT /tables`
- `GET /orders`
- `GET /orders?station=kitchen|bar`
- `GET /orders/:id`
- `PATCH /orders/:id/status`
- `GET /dining-sessions`
- `GET /dining-sessions/:id`
- `POST /dining-sessions/:id/payments`
- `POST /dining-sessions/:id/refunds`
- `PATCH /dining-sessions/:id/status`
- `GET /payment-transactions?needsReview=true`, `POST /payment-transactions/:id/confirm`, `POST /payment-transactions/:id/resolve` (xem [vietqr-payment.md](vietqr-payment.md))
- `GET /reports/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`

## API Khách/App

Base path:

```txt
/v1/restaurant
```

Các API dùng `X-API-Key` hoặc mini app session token:

- `GET /menu`: lấy menu đang áp dụng hoặc menu được chọn.
- `GET /tables/:tableCode`: lấy thông tin bàn.
- `GET /menus`, `GET /promotions`: menu và khuyến mãi; "đang mở" tính theo `hotel.settings.timezone` (mặc định `Asia/Ho_Chi_Minh`).
- `POST /orders`: tạo order. Response có thêm `guestAccessToken`.
- `GET /orders/:id`, `GET /dining-sessions/:id`, `GET /dining-sessions/:id/vietqr`, `POST /orders/:id/cancel`: chỉ cho phép khi có header `X-Guest-Token` đúng bill, hoặc key gắn cố định phòng/bàn và bill do chính key đó tạo. Không nhận `tableCode`/`sessionId` trên query. Response phía khách che số điện thoại và không trả sự kiện nội bộ.

Kiểm tra khi tạo order:
- `items`: 1–50 dòng; `itemId` và `menuId` dạng UUID; `quantity` số nguyên 1–50; `note` tối đa 500 ký tự.
- Có món hết hàng, bị tắt hoặc không tồn tại → `400 ITEMS_UNAVAILABLE` kèm `itemIds`, không tạo order.
- Món không thuộc menu đang bật và đang trong giờ → `400 ITEMS_NOT_IN_ACTIVE_MENU`. Khách sạn chưa có menu nào thì cho đặt mọi món đang bán.
- Không còn dòng hợp lệ → `400 ORDER_EMPTY`.
- `tableCode` không tồn tại hoặc bàn không `active` → `400 TABLE_NOT_FOUND`.
- `source` chỉ nhận `table`, `online`, `tablet`, `voicebot`. `metadata` chỉ nhận `fulfillmentType`, `menuIds`.
- Mã order `FO` + 8 ký tự ngẫu nhiên, mã bill `DS` + 8 ký tự ngẫu nhiên, unique theo khách sạn.
- Option (C4): nhóm `required` bỏ trống → `OPTION_REQUIRED`; nhóm `single` chọn nhiều giá trị → `OPTION_SINGLE_ONLY`; giá trị không có trong nhóm → `OPTION_INVALID`. Admin không lưu được `priceDelta` âm (`INVALID_OPTION_PRICE`).
- Combo có món con bắt buộc đang hết hàng/tắt → `ITEMS_UNAVAILABLE`.
- Order, món, log, sự kiện, lượt dùng promotion và tổng bill ghi trong **một transaction DB**, có khoá dòng bill (C10).
- Promotion (C6): lượt dùng và ngân sách cộng bằng một câu UPDATE có điều kiện, không vượt `usageLimit`/`budgetLimit` khi nhiều order cùng lúc. Promotion vừa hết thì order được tính lại không có promotion đó.

Bill phía khách (`GET /dining-sessions/:id`) có thêm `serviceChargeTotal`, `vatTotal`, `roundingTotal`, `billingSnapshot` và `balance { remaining, overpaid }`.

## Liên kết với tablet/voice-bot

- Tablet mở food-order bằng runtime context từ tablet, không phụ thuộc `.env` của food-order.
- Nếu mở từ tablet theo chuẩn mới, food-order nhận `miniAppToken` và gửi event về tablet qua `postMessage`.
- Order tạo từ tablet hiện trong Guest Activity Feed nếu có tracking.
- Bot trả lời menu từ Restaurant API.
- Bot có thể gợi ý khách bấm nút `Đặt món` nếu muốn mở app food-order, nhưng không tự ép mở app.

## Hạn chế đã biết (cập nhật 2026-12-18 sau đợt sửa 2)

Chi tiết và kế hoạch sửa: [restaurant-vietqr-review-plan.md](restaurant-vietqr-review-plan.md).

Đã sửa trong đợt 1: phòng/bàn/bill lấy từ key hoặc guest token thay vì client; bỏ quyền xem/hủy bằng `tableCode`/`sessionId` trên query; validate `items`, từ chối order rỗng hoặc có món không bán được; giá override chỉ từ menu đang mở; menu và promotion theo múi giờ khách sạn; mã bill/order ngẫu nhiên và unique; ghi thanh toán trong transaction có khoá dòng bill; `media/delete` chỉ xoá media của khách sạn mình, upload giới hạn loại file và dung lượng; tablet không gắn API key lên URL; mini-app token tự làm mới.

Đã sửa trong đợt 2: phí phục vụ/VAT/làm tròn; tiền chỉ ghi ở bill, hoàn tiền/huỷ khoản thu có lý do; chuyển trạng thái order có kiểm soát; promotion nguyên tử và hoàn khi huỷ; `createOrder` trong transaction; kiểm option và combo; báo cáo từ dòng thanh toán theo ngày khách sạn; tra soát giao dịch QR.

Còn lại:
- QR bàn mới không chứa API key (T2, 2026-12-22), nhưng QR cũ có key vẫn chạy cho tới khi in lại QR và vô hiệu key đó. Khách quét QR trong lúc bill bàn đang mở thì gộp vào bill đó; chưa có cảnh báo bàn mở quá lâu.
- Key gắn phòng thấy mọi bill do key đó tạo, kể cả của khách trước. Sẽ tách theo `stayId` (Q21/Q24).
- "Tính vào phòng" (`room_charge`) chưa tạo công nợ phòng (R1, Q30) – đợt 3.
- Promotion chưa giới hạn theo khách/lượt lưu trú.
- Hai order đầu tiên cùng lúc của cùng một bàn/phòng có thể tạo hai bill (chưa có khoá khi tạo bill mới); phiên bàn ở đợt 3 sẽ xử lý.
- Hoá đơn điện tử chưa làm (Q29).
