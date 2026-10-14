# Mini App Adapter Contract

Tài liệu này mô tả “adapter contract” cho mini app: lớp map dữ liệu riêng của từng mini app sang các view chung như activity feed của khách, staff inbox và operations report.

## 1. Vì sao cần adapter

Mỗi mini app có schema riêng:

- Food-order có `orderCode`, `items`, `bill`, `paymentStatus`.
- Laundry có `orderCode`, `lines`, `total`.
- Transport có `requestCode`, `pickupLocation`, `guestPrice`.
- Maintenance có `ticketCode`, `severity`, `locationType`, `area`, `roomNumber`.

Nếu tablet, staff app và admin report tự hiểu từng schema, mỗi lần thêm app mới sẽ phải sửa nhiều màn hình. Adapter giải quyết bằng cách biến dữ liệu riêng thành một shape chung.

## 2. Shape chung

Adapter hiện chuẩn hóa 3 nhóm output:

- `MiniAppActivity`: dùng cho tablet “Hoạt động/Yêu cầu của bạn”.
- `MiniAppStaffInboxItem`: dùng cho staff inbox.
- `MiniAppOperationRow`: dùng cho operations report.

Các trường lõi:

- `id`, `sourceId`, `appKey` hoặc `type`.
- `title`: tên dễ đọc, lấy từ Mini App Catalog nếu có.
- `summary`: tóm tắt nghiệp vụ ngắn.
- `status`, `statusGroup`: trạng thái hiện tại và nhóm active/ended.
- `paymentStatus`, `paymentMethod`, `paymentReference`: nếu app có thanh toán.
- `assignedUserId`, `assignedUserName`, `assignedDepartmentKey`, `departments`.
- `sourceApiKeyId`, `sourceApiKeyLabel`, `sessionId`.
- `createdAt`, `updatedAt`, `submittedAt`.
- `canCancel`: khách có được hủy không.
- `deepLink`: thông tin để UI mở đúng app/record.
- `raw`: dữ liệu gốc để màn chi tiết vẫn có đủ thông tin riêng.

## 3. Vị trí code

Adapter registry nằm ở:

- `hospitality-voice-bot/apps/gateway/src/mini-apps/mini-app-adapters.ts`

Các endpoint đang dùng:

- Tablet activity feed: `GET /v1/hotel/my-activities`.
- Staff inbox: `GET /v1/staff/me/inbox` và `GET /v1/staff/inbox`.
- Operations report: phần mini-app trong `GET /v1/admin/operations-reports`.

## 4. Cách thêm mini app mới

Khi thêm app mới, cần làm tối thiểu:

1. Thêm Mini App Catalog với `appKey`, URL, permission, department, trigger và workflow.
2. Thêm adapter mới vào `miniAppAdapters`.
3. Adapter khai báo:
   - `appKey`
   - `activityType`
   - `sourcePrefix`
   - `defaultName`
   - `defaultDepartment`
   - `terminalStatuses`
   - `cancelableStatuses`
   - `codeOf`
   - `summaryOf`
   - `deepLinkOf`
4. Nếu app có dữ liệu riêng thì thêm mapper optional:
   - `amountOf`
   - `itemsOf`
   - `assignedUserIdOf`
   - `assignedDepartmentOf`
   - `sourceApiKeyIdOf`
   - `sessionIdOf`

## 5. Nguyên tắc

- Catalog quyết định nhãn, bộ phận, terminal status và cancelable status khi có cấu hình.
- Adapter chỉ là lớp dịch dữ liệu, không chứa nghiệp vụ xử lý trạng thái phức tạp.
- `raw` luôn được giữ để UI chi tiết không bị mất dữ liệu riêng của app.
- Trạng thái đóng/mở nên lấy từ catalog trước, fallback về adapter.
- Mini app mới không nên hardcode trực tiếp vào tablet/staff/admin nếu có thể đi qua adapter.

