# Staff Availability, Override và Work Transfer

## Mục tiêu

`Staff Availability` dùng để biết nhân viên nào đang có thể nhận việc, ai sắp nghỉ, ai đã offwork và ai còn việc tồn cần chuyển giao.

Tính năng này không thay thế chấm công và không ép khách sạn phải dùng ca cứng. Nó là lớp vận hành mềm để tránh miss yêu cầu phục vụ khách.

## Vì sao không dùng shift cứng ngay

Thực tế khách sạn có nhiều kiểu ca khác nhau theo bộ phận:

- Lễ tân có thể cần bàn giao 30 phút.
- Buồng phòng có thể làm hết việc rồi về.
- Bell, nhà hàng, kỹ thuật có cách vận hành khác nhau.
- Quản lý có thể là người xem việc tồn và chuyển giao, không nhất thiết nhân viên tự bàn giao.

Vì vậy MVP dùng mô hình:

```txt
Availability Schedule + Override + Work Transfer
```

## Trạng thái chuẩn

Status kỹ thuật:

- `upcoming_on`
- `idle`
- `available`
- `busy`
- `off_soon`
- `offwork`

Nhãn UI tiếng Việt:

- `upcoming_on`: Sắp On
- `idle`: Đang rỗi
- `available`: Đang nhận việc
- `busy`: Bận
- `off_soon`: Sắp nghỉ
- `offwork`: Offwork

## Lịch mặc định

Mỗi user theo khách sạn/bộ phận có thể có lịch mặc định:

- `defaultOnTime`: giờ bắt đầu nhận việc mặc định, ví dụ `08:00`.
- `defaultOffTime`: giờ nghỉ mặc định, ví dụ `17:00`.
- `workDays`: danh sách ngày làm việc, ví dụ `[1,2,3,4,5]`.
- `timezone`: theo khách sạn, ví dụ `Asia/Ho_Chi_Minh`.
- `offSoonMinutes`: số phút trước giờ off để chuyển sang `off_soon`.
- `autoStatusEnabled`: bật/tắt tự động tính trạng thái.

Nếu không có override, backend tự tính trạng thái từ lịch mặc định.

## Override tạm thời

Override dùng cho thay đổi trong ngày hoặc một khoảng ngắn:

- Hôm nay on muộn.
- Hôm nay off sớm.
- Nghỉ đột xuất.
- Làm thêm giờ.
- Bận đến một thời điểm.
- Quay lại lúc mấy giờ.

Override không làm mất lịch mặc định. Khi override hết hạn, hệ thống quay lại lịch mặc định.

Field chính:

- `statusOverride`
- `overrideOnTime`
- `overrideOffTime`
- `reason`
- `startsAt`
- `expiresAt`
- `approvalStatus`

Giai đoạn đầu có thể để `approvalStatus = auto_approved`. Sau này có thể thêm quản lý duyệt.

## Resolver trạng thái

Backend tính trạng thái theo thứ tự:

1. Nếu có override active và đã được duyệt, dùng override.
2. Nếu không có override, tính theo lịch mặc định.
3. Nếu không có lịch mặc định, fallback `available` khi user active.

Ví dụ:

- 07:30, default on `08:00` → `upcoming_on`.
- 08:30–16:30 → `available` hoặc `idle`.
- 16:31, default off `17:00`, offSoon `30` phút → `off_soon`.
- 17:10 → `offwork`.
- Override `busy` đến 15:00 → `busy`; sau 15:00 quay lại lịch mặc định.

## Assignment và cảnh báo

Khi gán việc:

- Ưu tiên `idle` và `available`.
- Cho gán `busy` nhưng cảnh báo nhẹ.
- Không khuyến nghị gán `off_soon`.
- Cảnh báo mạnh khi gán `offwork`.

Cảnh báo cần có:

- User `off_soon` còn việc active.
- User `offwork` còn việc active.
- Service hoặc mini-app order chưa assign quá SLA.
- Có thay đổi override bất thường.

## Work Transfer

Quản lý hoặc supervisor có thể:

- chọn nhiều service submissions hoặc mini-app orders nếu màn xử lý hỗ trợ.
- chuyển sang user khác.
- chuyển sang department khác.
- thêm note chung.

Workload hiện tính service submissions và mini-app activity đã assign cho user. Mini-app assignment được lưu theo entity/metadata tương ứng để staff app, supervisor và operations report nhìn cùng một current handler.

## Handover alert tự động

Khi một `service_submission` đang mở đã gán cho nhân viên, hệ thống sẽ cảnh báo bàn giao nếu nhân viên:

- đang trong cửa sổ `off_soon` theo `offSoonMinutes`, mặc định 30 phút trước giờ off.
- đã `offwork`.

`busy` không kích hoạt handover alert. `busy` chỉ có nghĩa là nhân viên đang bận/không nên nhận thêm việc mới, nhưng việc đang giữ vẫn có thể chính là việc họ đang xử lý.

Staff app hiển thị nhãn `Cần bàn giao` ngay trên card việc của nhân viên đó. Nhân viên có thể nhập note bàn giao rồi chọn:

- `Bàn giao ca sau`: gỡ user hiện tại, giữ việc trong pool của bộ phận để ca sau nhận tiếp.
- `Về hàng chờ chung`: gỡ cả user và department, đưa việc về hàng chờ chung.

Backend ghi event:

- `handover.requested` trong `service_submission_events`.
- `service.handover.requested` trong notification workflow nếu rule notification đang áp dụng.

Cron notification cũng cảnh báo `service.escalation.assignee_unavailable` khi người đang giữ việc ở trạng thái `off_soon` hoặc `offwork`.

## Staff app

Staff app thêm card trạng thái:

- trạng thái hiện tại.
- giờ on/off đang áp dụng hôm nay.
- số việc đang giữ.
- nút đổi nhanh:
  - Đang rỗi
  - Đang nhận việc
  - Bận
  - Sắp nghỉ
  - Offwork
  - Sắp On

Khi đổi trạng thái có thể nhập:

- lý do.
- giờ on/off tạm thời.
- thời điểm hết hiệu lực.

## Admin/Supervisor

Admin hoặc supervisor có thể xem:

- ai đang nhận việc.
- ai sắp nghỉ.
- ai offwork nhưng còn việc.
- số việc active theo user.
- lịch sử đổi trạng thái.

Giai đoạn sau có thể thêm approval:

- user xin đổi lịch mặc định.
- user xin override bất thường.
- quản lý duyệt hoặc từ chối.

## DB MVP

### `staff_availability_settings`

Lưu lịch mặc định theo user/hotel/department.

Field đề xuất:

- `id`
- `hotelId`
- `userId`
- `departmentKey`
- `defaultOnTime`
- `defaultOffTime`
- `workDays`
- `timezone`
- `offSoonMinutes`
- `autoStatusEnabled`
- `metadata`
- `createdAt`
- `updatedAt`

### `staff_availability_overrides`

Lưu override tạm thời.

Field đề xuất:

- `id`
- `hotelId`
- `userId`
- `departmentKey`
- `statusOverride`
- `overrideOnTime`
- `overrideOffTime`
- `reason`
- `startsAt`
- `expiresAt`
- `approvalStatus`
- `approvedBy`
- `approvedAt`
- `metadata`
- `createdAt`
- `updatedAt`

### `staff_availability_events`

Lưu audit log.

Field đề xuất:

- `id`
- `hotelId`
- `userId`
- `departmentKey`
- `eventType`
- `previousStatus`
- `nextStatus`
- `reason`
- `actor`
- `payload`
- `createdAt`

## API MVP

Staff APIs:

```http
GET   /v1/staff/me/availability
PATCH /v1/staff/me/availability/status
PATCH /v1/staff/me/availability/settings
GET   /v1/staff/me/availability/events
```

Quyền cần có:

- `staff_availability:update_self` cho các API availability của chính nhân viên.
- `staff_handover:request` cho thao tác bàn giao việc từ Staff app.
- Giai đoạn hiện tại: khi nhân viên bấm `Offwork`, bắt buộc nhập lý do và tạo request `pending`; trạng thái chỉ đổi thật sau khi quản lý duyệt.

Admin/Supervisor APIs:

```http
GET   /v1/admin/hotels/:slug/staff-availability
GET   /v1/admin/hotels/:slug/staff-workload
PATCH /v1/admin/hotels/:slug/staff-availability/:userId/status
PATCH /v1/admin/hotels/:slug/staff-availability/:userId/settings
POST  /v1/admin/hotels/:slug/service-submissions/bulk-assign
```

Quyền cần có:

- `staff_availability:read` để xem availability/workload.
- `staff_availability:manage` để quản lý trạng thái/lịch của nhân viên.
- `staff_handover:approve` để duyệt/từ chối request Offwork ở giai đoạn hiện tại; sau này mở rộng cho handover.
- `service:assign` vẫn dùng cho gán/chuyển người xử lý service.

## Workload / gợi ý người xử lý

Đã có API `GET /v1/admin/hotels/:slug/staff-workload`.

API này trả về danh sách user theo hotel membership, kèm:

- `availability.status`: trạng thái làm việc hiện tại.
- `openCount`: số service submission đang mở được gán cho user.
- `score`: điểm gợi ý nội bộ, dùng để sắp xếp người phù hợp.
- `recommended`: user được hệ thống gợi ý ưu tiên.
- `warning`: cảnh báo mềm khi user đang `busy`, `off_soon`, `offwork` hoặc `upcoming_on`.

Nguyên tắc MVP:

- Không tự động giao việc thay người quản lý.
- Dropdown gán việc ưu tiên user có `recommended = true`.
- Trang admin `/service-submissions` có panel workload khi lọc theo một khách sạn.
- Nếu chọn user sắp nghỉ, bận hoặc offwork thì UI chỉ cảnh báo mềm.
- Điểm workload tính real-time từ membership, availability và service submissions chưa kết thúc.
- Cron notification tự cảnh báo khi user được gán việc chuyển sang `off_soon` hoặc `offwork` mà vẫn còn submission chưa kết thúc.

## MVP đã triển khai

Đã có backend nền:

- Entity `staff_availability_settings`.
- Entity `staff_availability_overrides`.
- Entity `staff_availability_events`.
- Resolver trạng thái theo override trước, lịch mặc định sau.
- Staff API đọc/cập nhật trạng thái và lịch mặc định.
- Admin API đọc/cập nhật availability theo user.
- Staff bấm `Offwork` tạo `staff_availability_overrides.approvalStatus = pending`.
- Admin/Supervisor duyệt request Offwork thì override chuyển `approved` và mới được tính là trạng thái hiệu lực.
- Admin/Supervisor từ chối request Offwork thì override chuyển `rejected`, không ảnh hưởng trạng thái hiện tại.
- Staff có thể hủy request khi còn `pending`; override chuyển `cancelled`.
- Notification `staff.offwork.approval_requested` gửi tới quản lý/hotel theo notification rule hoặc fallback hotel-wide.
- Notification chỉ là kênh cảnh báo; request pending vẫn duyệt được ở `/supervisor`.
- Staff app cũng hiển thị khối duyệt Offwork nếu tài khoản có quyền `staff_handover:approve`.
- Admin API bulk assign nhiều service submission cùng lúc.
- Admin API workload để gợi ý người xử lý theo trạng thái và số việc đang mở.
- Permission riêng cho availability/handover, không dùng chung `service:assign`.
- Notification escalation `service.escalation.assignee_unavailable` khi người xử lý sắp nghỉ/offwork còn việc mở.

Đã có Staff app:

- Card `Trạng thái làm việc`.
- Hiển thị trạng thái hiện tại.
- Hiển thị giờ on/off đang áp dụng.
- Nút nhanh: Đang rỗi, Đang nhận việc, Bận, Sắp nghỉ, Offwork.
- Cấu hình nhanh giờ on/off mặc định.

Chưa làm trong MVP đầu:

- Approval khi nhân viên thay đổi lịch/override.

## Nguyên tắc

- Không làm chấm công trong MVP.
- Không ép mọi bộ phận phải bàn giao ca.
- Không tự động chuyển việc khi user offwork.
- Luôn cảnh báo trước khi giao việc cho user không sẵn sàng.
- Lịch mặc định không bị mất khi có override.
- Mọi thay đổi availability phải có event log.
