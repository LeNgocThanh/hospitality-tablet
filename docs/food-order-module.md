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
- Khi bill chưa hoàn tất, order mới từ cùng context được gộp vào dining session đang mở.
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

- Nhận context qua query: `apiUrl`, `apiKey`/`xApiKey`/`key`, `hotelId`, `sessionId`, `lang`, `roomNumber`, `tableCode`, `source`, `sourceTabletLabel`.
- Ưu tiên `miniAppToken` bằng header `Authorization: Bearer ...`; nếu không có token thì fallback `X-API-Key`.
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

Backend tính lại giá dựa trên món + option price delta và lưu vào snapshot.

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

`completed` và `cancelled` là trạng thái cuối ở UI.

Thanh toán là field riêng `paymentStatus`:

```txt
unpaid -> partially_paid -> paid
          └──────────────> refunded / voided
```

- `paid` không phải trạng thái phục vụ cuối.
- Order/bill có thể đã thanh toán nhưng vẫn đang phục vụ.
- Muốn hoàn tất order/bill ở UI cần đảm bảo payment đã phù hợp.
- Báo cáo doanh thu dựa trên thanh toán, không dựa trên service status.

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
- `PATCH /dining-sessions/:id/status`
- `GET /reports/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`

## API Khách/App

Base path:

```txt
/v1/restaurant
```

Các API dùng `X-API-Key` hoặc mini app session token:

- `GET /menu`: lấy menu đang áp dụng hoặc menu được chọn.
- `GET /tables/:tableCode`: lấy thông tin bàn.
- `POST /orders`: tạo order.
- `GET /orders/:id`: khách xem trạng thái order theo context API key/session/table.
- `POST /orders/:id/cancel`: khách hủy order khi còn trạng thái cho phép.

## Liên kết với tablet/voice-bot

- Tablet mở food-order bằng runtime context từ tablet, không phụ thuộc `.env` của food-order.
- Nếu mở từ tablet theo chuẩn mới, food-order nhận `miniAppToken` và gửi event về tablet qua `postMessage`.
- Order tạo từ tablet hiện trong Guest Activity Feed nếu có tracking.
- Bot trả lời menu từ Restaurant API.
- Bot có thể gợi ý khách bấm nút `Đặt món` nếu muốn mở app food-order, nhưng không tự ép mở app.
