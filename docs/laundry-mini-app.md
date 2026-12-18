# Laundry Mini App

Laundry mini-app là app đặt dịch vụ giặt là cho khách, tách riêng với Service Registry vì có catalog đồ, bảng giá, order, bill và báo cáo riêng.

## Thành phần

- Backend module: `hospitality-voice-bot/libs/laundry`.
- Guest API: `/v1/laundry/catalog`, `/v1/laundry/orders`, `/v1/laundry/orders/:id/vietqr`.
- Admin API: `/v1/admin/hotels/:slug/laundry/*`.
- Admin UI: `/laundry`.
- Mini app UI: `hospitality-laundry`, chạy dev mặc định ở `http://localhost:5176`.
- Mini App Catalog key: `laundry`.
- App đã bám Mini App Protocol: đọc launch context chuẩn, ưu tiên `miniAppToken`, gửi `postMessage` chuẩn và map về activity feed.

## Dữ liệu chính

- `laundry_categories`: nhóm đồ giặt.
- `laundry_items`: loại đồ cụ thể, ví dụ áo sơ mi, quần dài, váy.
- `laundry_prices`: giá theo từng loại đồ và loại giặt.
- `laundry_orders`: order/bill giặt là của khách, có `paymentStatus`.
- `laundry_order_lines`: từng dòng đồ khách chọn, có snapshot tên/giá tại thời điểm đặt.
- `laundry_status_logs`: lịch sử đổi trạng thái order và thanh toán.
- `payment_transactions`: giao dịch VietQR/payment dùng chung, với `targetType='laundry_order'`.

## Admin UI

Trang `/laundry` gồm 4 tab:

- `Catalog & Giá`: tạo nhóm đồ, loại quần áo/đồ giặt và bảng giá theo loại giặt.
- `Orders`: xem order giặt là, lọc theo trạng thái/ngày và đổi trạng thái xử lý.
- `Bills`: xem bill theo order, lọc theo thanh toán, cập nhật trạng thái thanh toán và đối soát giao dịch VietQR.
- `Báo cáo`: tổng order, doanh thu đã thanh toán, số tiền chưa thu, thống kê theo trạng thái và loại đồ bán nhiều.

## Loại dịch vụ

- `wash`: giặt.
- `dry_clean`: giặt khô.
- `iron`: là/ủi.
- `wash_iron`: giặt + là.
- `express`: xử lý nhanh.

## Trạng thái order

- `submitted`: mới gửi.
- `accepted`: đã nhận.
- `processing`: đang xử lý.
- `ready`: sẵn sàng giao.
- `delivered`: đã giao.
- `completed`: hoàn thành.
- `cancelled`: đã hủy.

## Trạng thái thanh toán

- `unpaid`: chưa thanh toán.
- `paid`: đã thanh toán.
- `refunded`: đã hoàn tiền.
- `voided`: đã hủy thanh toán.

## Luồng khách dùng

1. Tablet nhận mini-app catalog `laundry`.
2. Khách nói/chat keyword như `giặt là`, `giặt đồ`, `laundry`.
3. Bot trả CTA `miniapp://laundry`.
4. Tablet mở `hospitality-laundry` trong iframe, truyền launch context chuẩn như `apiUrl`, `hotelId`, `sessionId`, `lang`, `roomNumber`, `sourceTabletLabel` và `miniAppToken` (tablet không còn truyền `apiKey`, xem [mini-app-protocol.md](mini-app-protocol.md)).
5. Mini app tải catalog/bảng giá từ `/v1/laundry/catalog`.
6. Khách chọn loại đồ + loại giặt + số lượng.
7. Mini app gửi `/v1/laundry/orders`.
8. Mini app gửi `postMessage` event `laundry_order.submitted` để tablet refresh activity feed.

## Launch context

`hospitality-laundry` đọc các query chuẩn từ host:

- `apiUrl`
- `apiKey` hoặc `xApiKey`
- `hotelId`
- `sessionId`
- `lang`
- `roomNumber`
- `tableCode`
- `source`
- `sourceTabletLabel`
- `miniAppToken`, `miniAppTokenType`, `miniAppTokenExpiresIn`

Khi có `miniAppToken`, app ưu tiên gọi API bằng:

```http
Authorization: Bearer <miniAppToken>
```

Nếu không có token, app fallback:

```http
X-API-Key: <tablet-api-key>
```

## Event gửi về host

Laundry gửi các event chuẩn:

- `miniapp.ready`: app đã sẵn sàng.
- `laundry_order.submitted`: khách gửi order giặt là.
- `laundry_order.cancelled`: khách hủy order khi còn `submitted`.
- `laundry_order.payment.updated`: khách mở/tạo thông tin thanh toán VietQR hoặc trạng thái payment thay đổi.
- `miniapp.error`: lỗi tải catalog, gửi/hủy order hoặc tạo VietQR.

Payload event luôn kèm context cơ bản như `hotelId`, `lang`, `source`, `sourceTabletLabel`, `roomNumber`, `tableCode` và dữ liệu order/payment liên quan.

## UI trong tablet iframe

Mini app laundry được thiết kế theo hướng iframe-friendly để tránh mất giỏ hàng khi chạy bên trong tablet:

- Layout một cột, ưu tiên danh sách loại đồ và giá theo chiều dọc.
- Thanh giỏ hàng sticky ở đáy iframe luôn hiển thị tổng số món và tổng tiền.
- Khi khách bấm `Thêm`, món được đưa vào giỏ; bottom sheet chỉ mở khi khách bấm `Thanh toán`.
- Form thông tin khách/phòng/ghi chú nằm trong bottom sheet giỏ hàng.
- Sau khi gửi order thành công, giỏ hàng tự đóng và mini app hiển thị mã order gần nhất.
- Mini app lưu lịch sử order gần nhất vào `localStorage` theo `sessionId`, có tab `Lịch sử`.
- Khách có thể hủy order ngay trong mini app nếu trạng thái còn `submitted`.
- Nếu khách sạn bật VietQR cho laundry, khách có thể mở QR trong lịch sử order để chuyển khoản đúng mã `LD-...`.

## Tablet activity

- Tablet `Yêu cầu của bạn` đã gom thêm `laundry_order` vào activity feed.
- Laundry order hiển thị ở tab đang thực hiện/đã kết thúc giống service và food-order.
- Nếu order còn `submitted`, khách có thể hủy ngay từ tablet.

## Staff app

- Staff inbox đã đọc được `laundry_order` nếu user có permission `miniapp:laundry:read`.
- Bộ phận buồng phòng hoặc người có department `all/frontdesk` có thể thấy order giặt là.
- Staff có permission `miniapp:laundry:status:update` có thể đổi trạng thái order.

## Quyền

- Guest/tablet: `miniapp:laundry:create`, `miniapp:laundry:read`.
- Staff housekeeping: `miniapp:laundry:read`, `miniapp:laundry:status:update`.
- Admin: `miniapp:laundry:manage`, `miniapp:laundry:payment:update`.

Lưu ý: API key hoặc role cũ cần được tick thêm scope/permission laundry nếu muốn dùng đủ app mới.

## Giới hạn hiện tại

- Bill giặt là đang gắn 1-1 với `laundry_order`, chưa có bill gom nhiều order như food-order.
- Chưa nối notification workflow riêng cho laundry.
- Lịch sử trong mini app đang lưu local theo thiết bị/session; nếu đổi thiết bị hoặc xóa localStorage thì mini app không còn lịch sử cục bộ, nhưng tablet activity vẫn lấy từ backend theo API key/session.
