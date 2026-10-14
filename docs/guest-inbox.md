# Guest Inbox

Guest Inbox là trang vận hành nhẹ cho admin/staff xem một khách theo thiết bị/API key.

## Mục tiêu

- Gom dữ liệu theo thiết bị/API key trước, sau đó mới gom các `sessionId` phát sinh từ thiết bị đó.
- Phục vụ giai đoạn khách chưa đăng nhập; mỗi tablet/API key được xem như một guest context.
- Giúp admin nhìn nhanh khách đã chat gì, mở/gửi dịch vụ nào, đặt món nào.
- Highlight việc cần chú ý nhưng không thay thế màn xử lý chuyên sâu như Service Submissions, Staff Inbox hoặc Restaurant Orders.

## Dữ liệu đang gom

Guest Inbox hiện gom:

- API key loại `tablet` hoặc `staff_device`.
- `ConversationLifecycle` và conversations theo session liên quan thiết bị.
- `ServiceSubmission` theo `sourceApiKeyId`.
- `FoodOrder` theo metadata `sourceApiKeyId`.
- `LaundryOrder` theo metadata `sourceApiKeyId`.
- Mini App Catalog để lấy SLA/mapping cho mini-app như food-order, laundry, transport, maintenance và Lost & Found.

## Filter và phân trang

Trang hỗ trợ:

- Chọn khách sạn.
- Filter khoảng thời gian `from/to`.
- Search thiết bị/API key.
- Phân trang danh sách thiết bị.
- Phân trang timeline hoạt động.

## Timeline

Timeline theo thiết bị gồm:

- Hội thoại.
- Service submission.
- Food-order.
- Laundry order.

Food-order hiển thị:

- Mã order/bàn/phòng.
- Tổng tiền.
- Trạng thái phục vụ.
- Trạng thái thanh toán.
- Guest name/phone/room/session nếu có.
- Danh sách món đã gọi.
- Badge SLA nếu order sắp/quá hạn theo Mini App Catalog.

## SLA food-order

Guest Inbox đọc cấu hình từ `MiniAppCatalog.appKey = food_order`.

Các rule được hiểu:

- `submitted.responseDueMin`: cần nhận order.
- `accepted.nextStepDueMin`: cần chuyển bước tiếp theo.
- `preparing.nextStepDueMin`: cần chuyển bước tiếp theo.
- `ready.nextStepDueMin`: cần chuyển bước tiếp theo.
- `served.paymentReminderMin`: cần nhắc thanh toán nếu `paymentStatus` chưa phải `paid`.

Nếu order còn trong ngưỡng cảnh báo, hiển thị badge warning. Nếu quá hạn, hiển thị badge danger.

## Ranh giới với màn khác

- `/guest-inbox`: nhìn toàn cảnh theo guest/device.
- `/service-submissions`: xử lý service submissions.
- `/service-audit`: xem timeline sâu của một service submission.
- `/restaurant`: xử lý orders, bếp/bar, bill, payment.
- `/staff-inbox`: màn xử lý theo department.

Guest Inbox không nên chứa quá nhiều action xử lý trực tiếp để tránh chồng chéo trách nhiệm.
