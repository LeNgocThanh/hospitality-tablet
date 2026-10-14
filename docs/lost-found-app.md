# Lost & Found App

Lost & Found là mini-app/quy trình quản lý đồ thất lạc và đồ tìm thấy trong khách sạn.

## Nguyên tắc nghiệp vụ

- Lost & Found không vận hành như service/order thông thường vì có case có thể kéo dài hoặc chưa tìm thấy ngay.
- Hệ thống tách thành `case` dài hạn và `task` ngắn hạn.
- `case` lưu hồ sơ: khách báo mất, đồ tìm thấy, mô tả, ảnh, vị trí, phòng, thông tin liên hệ, trạng thái trả đồ.
- `task` là việc cụ thể cho nhân viên: kiểm tra phòng, hỏi housekeeping, gọi lại khách, xác minh đồ, hẹn trả.
- Workload nhân viên nên tính theo `task` đang mở, không ép mọi `case` phải hoàn thành.
- Case `not_found` hoặc `dormant` không nên làm nhân viên bị kẹt việc, nhưng vẫn được giữ để tìm kiếm/match sau này.

## Trạng thái case

Domain status catalog: `lost_found_case`.

- `reported`: mới báo.
- `searching`: đang tìm kiếm.
- `pending_guest_info`: chờ khách bổ sung thông tin.
- `not_found`: chưa tìm thấy sau bước tìm kiếm ban đầu.
- `dormant`: theo dõi dài hạn, không còn là việc nóng.
- `reopened`: mở lại khi có thông tin mới.
- `found`: đã tìm thấy đồ.
- `matched`: đã khớp đồ với khách/chủ sở hữu.
- `return_scheduled`: đã hẹn trả.
- `returned`: đã trả khách.
- `archived`: lưu hồ sơ.
- `cancelled`: hủy hồ sơ.

## Trạng thái task

- `open`: việc cần xử lý.
- `claimed`: nhân viên đã nhận.
- `done`: đã hoàn thành task.
- `cancelled`: hủy task.

## DB chính

Backend thêm module `@app/lost-found`.

- `lost_found_cases`: hồ sơ thất lạc/tìm thấy.
- `lost_found_tasks`: task ngắn hạn sinh từ case.
- `lost_found_events`: timeline/audit của case và task.

Các trường quan trọng:

- `hotelId`, `caseCode`, `type`, `status`.
- `guestName`, `guestPhone`, `guestEmail`, `roomNumber`.
- `locationType`, `locationText`, `itemCategory`, `itemName`, `description`.
- `attachments`, `matchedCaseId`, `returnMethod`, `returnNote`, `returnedAt`.
- `assignedUserId`, `assignedUserName`, `assignedDepartmentKey`, `assignedAt`.
- `firstResponseDueAt`, `initialSearchDueAt`, `nextFollowUpAt`, `retentionUntil`, `returnDueAt`.
- `metadata.sourceApiKeyId`, `metadata.sessionId` để tablet/mini-app xem lịch sử theo thiết bị/phiên.

## API MVP

Guest/API key:

- `POST /v1/lost-found/cases`: khách tạo hồ sơ báo mất/đồ tìm thấy.
- `GET /v1/lost-found/cases/recent`: khách xem các hồ sơ gần đây theo API key/session.
- `GET /v1/lost-found/cases/:id`: khách xem chi tiết hồ sơ của mình.
- `PATCH /v1/lost-found/cases/:id/cancel`: khách hủy case giai đoạn sớm.
- `POST /v1/lost-found/media/upload`: khách upload ảnh/video đồ thất lạc/tìm thấy lên Cloudinary.
- `POST /v1/lost-found/media/delete`: khách xóa media vừa upload trước khi gửi hồ sơ.
- `GET /v1/hotel/activities`: tablet gom Lost & Found case vào activity feed chung theo API key/session.

Admin/JWT:

- `GET /v1/admin/hotels/:slug/lost-found/cases`: danh sách/filter case.
- `POST /v1/admin/hotels/:slug/lost-found/cases`: tạo case nội bộ.
- `GET /v1/admin/hotels/:slug/lost-found/cases/:id`: chi tiết case.
- `PATCH /v1/admin/hotels/:slug/lost-found/cases/:id`: cập nhật case.
- `PATCH /v1/admin/hotels/:slug/lost-found/cases/:id/status`: đổi trạng thái case.
- `POST /v1/admin/hotels/:slug/lost-found/cases/:id/tasks`: tạo task ngắn hạn.
- `PATCH /v1/admin/hotels/:slug/lost-found/cases/:id/tasks/:taskId/status`: đổi trạng thái task.

Staff:

- `GET /v1/staff/me/inbox`: trả Lost & Found case vào Staff Inbox theo membership/department và permission `miniapp:lost_found:read`.
- `PATCH /v1/staff/me/lost-found-cases/:id/status`: nhân viên đổi trạng thái case, lưu actor/note vào timeline.
- `GET /v1/staff/inbox`: legacy/API key staff inbox cũng có thể trả Lost & Found case khi scope hợp lệ.

## Catalog và permission

Mini App Catalog:

- `appKey`: `lost_found`.
- URL mặc định: `http://localhost:5179`.
- `statusDomain`: `lost_found_case`.
- Department mặc định: `frontdesk`, fallback thêm `housekeeping`.
- Trigger mẫu: `mất đồ`, `thất lạc`, `nhặt được`, `lost item`, `lost and found`, `found item`.

Permission namespace:

- `miniapp:lost_found:create`
- `miniapp:lost_found:read`
- `miniapp:lost_found:status:update`
- `miniapp:lost_found:manage`

API key tablet mặc định có quyền `create/read`; staff device có quyền `read/status:update`.

## UI hiện có

- Admin `/lost-found`: danh sách case, filter trạng thái/type/thời gian/từ khóa, tạo case nhanh, xem chi tiết, đổi trạng thái, tạo task ngắn hạn, đổi trạng thái task và xem timeline.
- Staff app: hiển thị Lost & Found trong inbox, xem thông tin đồ vật/khách/vị trí/task liên quan, nhận việc khi case còn mới và đổi trạng thái theo Status Catalog `lost_found_case`.
- Staff web và staff mobile hiển thị trạng thái kho, cho nhân viên chọn kho/ngăn/kệ, lưu kho hoặc xuất kho ngay trong chi tiết case.
- Admin và Staff app có upload ảnh/video bằng Cloudinary vào `attachments` của case/timeline.
- Mini app `hospitality-lost-found`: mở từ tablet qua Mini App Catalog `lost_found`, cho khách báo mất đồ/nhặt được đồ, upload ảnh/video, xem lịch sử theo session/API key và hủy hồ sơ khi còn `reported` hoặc `pending_guest_info`.
- Mini app `hospitality-lost-found` hiển thị trạng thái kho trong lịch sử để khách biết đồ đã được lưu kho/xuất kho nhưng không cho khách thao tác kho.
- Tablet hiển thị Lost & Found trong “Yêu cầu của bạn”, có label trạng thái, preview ảnh/video và nút hủy khi case còn được phép hủy.
- Tablet có fallback URL dev `VITE_LOST_FOUND_APP_URL`/`http://localhost:5179` cho trường hợp catalog DB cũ chưa có `lost_found`; môi trường chạy thật vẫn nên cấu hình Mini App Catalog và scope API key đầy đủ.

## Cloudinary

Lost & Found dùng chung bộ env Cloudinary hệ thống:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `CLOUDINARY_LOST_ITEMS_FOLDER=lost_items_images`

## Hướng mở rộng UI

- Matching: gợi ý match giữa `lost_report` và `found_item` theo category, itemName, mô tả, vị trí và thời gian.
- Staff app nâng cao: update task riêng và ghi chú task cho từng bước tìm kiếm/trả đồ.

## Kho lưu trữ

- Lost & Found có bảng `lost_found_storage_locations` để cấu hình kho/kệ/ngăn theo từng khách sạn.
- Case có trạng thái phụ `storageStatus` độc lập với trạng thái nghiệp vụ chính: `not_stored`, `stored`, `released`, `disposed`.
- Case lưu thêm `storageLocationId`, `storageCode`, `storageSlot`, `storageNote`, `storedAt`, `storedByName`, `releasedAt`, `releasedByName` để truy vết đồ đang nằm ở đâu.
- Admin `/lost-found` có card tạo/ẩn/bật lại kho lưu trữ và thao tác lưu kho/xuất kho ngay trong chi tiết case.
- Lưu kho ghi timeline `storage.stored`; xuất kho ghi timeline `storage.released`.
- Không xóa cứng kho lưu trữ để tránh mất lịch sử các case cũ đã từng nằm trong kho đó.
