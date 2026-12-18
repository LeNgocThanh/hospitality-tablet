# Notification Rules & Service Assignment

Tài liệu này ghi lại phần mới đã làm sau khi hệ thống có user/JWT/RBAC và notification trong app.

Mục tiêu của phần này:

- Cho admin tự cấu hình rule thông báo theo event/status/department/user.
- Không còn chỉ phụ thuộc rule mặc định trong code.
- Gán yêu cầu dịch vụ cho user hoặc bộ phận.
- Lưu audit actor rõ ràng khi có người hoặc thiết bị thao tác.
- Vẫn giữ flow tablet/API key cũ không bắt khách đăng nhập.

## 1. Notification trong app

Hệ thống hiện có 3 bảng chính:

- `notifications`: thông báo hiển thị trong app/admin theo khách sạn, user, department hoặc role.
- `notification_deliveries`: log gửi notification theo channel; hiện channel nền là `app`.
- `notification_rules`: rule cấu hình cách match event và target nhận thông báo.

Trang admin:

```txt
/notifications
```

Trang này có 2 phần:

- `Inbox`: danh sách notification của user hiện tại.
- `Rules`: cấu hình rule notification nếu user có quyền `notification:rule:manage`.

## 2. Notification rule engine

Khi có event nghiệp vụ, backend sẽ:

1. Xác định `hotelId`.
2. Tạo context event.
3. Tìm `notification_rules` đang bật của khách sạn.
4. Match theo conditions.
5. Nếu có rule phù hợp, gửi notification theo targets của rule.
6. Nếu không có rule phù hợp, fallback về rule mặc định.

Rule mặc định hiện tại:

- Service submission: gửi tới department của service.
- Food-order: gửi tới department `restaurant`.
- Survey thấp: gửi tới department cấu hình trong Hotel Settings, mặc định `frontdesk`.

## 3. Conditions của notification rule

Rule có thể match theo các field:

```json
{
  "eventType": "service.submitted",
  "sourceType": "service_submission",
  "status": "submitted",
  "paymentStatus": "paid",
  "serviceKey": "housekeeping_request",
  "departmentKey": "housekeeping"
}
```

Các event thường dùng:

- `service.submitted`
- `service.cancelled`
- `service.status.acknowledged`
- `service.status.processing`
- `service.status.completed`
- `service.status.cancelled`
- `service.escalation.unassigned`
- `service.escalation.unacknowledged`
- `service.escalation.service_due`
- `service.escalation.service_overdue`
- `service.escalation.assignee_unavailable`
- `food_order.submitted`
- `food_order.cancelled`
- `food_order.status.accepted`
- `food_order.status.preparing`
- `food_order.status.ready`
- `food_order.status.served`
- `food_order.status.completed`
- `food_order.payment.paid`
- `food_order.payment.unpaid`
- `survey.low_score`

Riêng `survey.low_score` được tạo khi tablet gửi survey có điểm thấp hơn ngưỡng cấu hình của khách sạn. Ngưỡng mặc định là nhỏ hơn `4/5`.

## 4. Targets của notification rule

Rule có thể gửi tới:

```json
[
  { "type": "department", "departmentKey": "frontdesk" },
  { "type": "user", "userId": "..." },
  { "type": "hotel" }
]
```

Ý nghĩa:

- `department`: gửi cho user có membership trong department đó.
- `user`: gửi thẳng tới một user cụ thể.
- `hotel`: gửi ở scope khách sạn, không khóa theo department cụ thể.

Nếu target department để trống ở UI, hệ thống dùng department điều kiện hoặc `all`.

## 5. Template notification

Rule có thể override title/body mặc định:

```json
{
  "title": "Order món mới",
  "body": "Có order mới cần xử lý. Trạng thái: {{status}}."
}
```

Template hỗ trợ biến đơn giản:

- `{{eventType}}`
- `{{sourceType}}`
- `{{status}}`
- `{{paymentStatus}}`
- `{{serviceKey}}`
- `{{sourceId}}`

Nếu title/body để trống, backend dùng nội dung mặc định.

## 6. API notification rules

Các API dùng JWT và `PermissionGuard`.

```http
GET    /v1/notifications/rules?hotelId=<hotelSlug>
POST   /v1/notifications/rules
PATCH  /v1/notifications/rules/:id
DELETE /v1/notifications/rules/:id
```

Quyền cần có:

```txt
notification:rule:manage
```

Các API notification inbox:

```http
GET   /v1/notifications
GET   /v1/notifications/unread-count
PATCH /v1/notifications/:id/read
PATCH /v1/notifications/:id/archive
POST  /v1/notifications/mark-all-read
```

Quyền cần có:

```txt
notification:read
```

## 7. Seed notification rules mẫu

Đã có script seed rule mẫu:

```txt
hospitality-voice-bot/scripts/seed-notification-rules.ts
```

Chạy bằng:

```bash
pnpm --dir hospitality-voice-bot seed:notification-rules
```

Script idempotent:

- Chạy lần đầu sẽ tạo rule.
- Chạy lại sẽ update rule có `metadata.seedKey` tương ứng.
- Không xóa rule custom admin tự tạo.

Rule mẫu hiện có:

- Service mới → bộ phận phụ trách.
- Service bị hủy → bộ phận phụ trách.
- Order món mới → nhà hàng.
- Order đã thanh toán → nhà hàng.

## 8. Service assignment

Service submission hiện có thêm các field assignment:

```txt
assignedUserId
assignedUserName
assignedDepartmentKey
assignedBy
assignedAt
```

Ý nghĩa:

- `assignedUserId`: user được giao xử lý.
- `assignedUserName`: tên hiển thị của user được giao.
- `assignedDepartmentKey`: bộ phận được giao xử lý.
- `assignedBy`: actor đã thực hiện thao tác gán.
- `assignedAt`: thời điểm gán.

Các field này nullable để không phá dữ liệu cũ.

## 9. Service assignment audit

Khi gán xử lý, backend ghi event:

```txt
assignment.updated
```

Payload event gồm:

```json
{
  "previousAssignment": {
    "assignedUserId": null,
    "assignedUserName": null,
    "assignedDepartmentKey": null
  },
  "assignment": {
    "assignedUserId": "...",
    "assignedUserName": "Reception A",
    "assignedDepartmentKey": "frontdesk"
  },
  "note": "Giao lễ tân xử lý",
  "actor": {
    "source": "user",
    "userId": "...",
    "username": "reception",
    "displayName": "Reception A",
    "role": "frontdesk_staff"
  }
}
```

Timeline này hiển thị được trong Service Audit vì dùng chung bảng `service_submission_events`.

## 10. API service assignment

Admin/JWT:

```http
PATCH /v1/admin/hotels/:slug/service-submissions/:id/assignment
```

Staff JWT:

```http
PATCH /v1/staff/me/service-submissions/:id/assignment
```

Staff/API key:

```http
PATCH /v1/staff/service-submissions/:id/assignment
X-API-Key: <staff_device_or_integration_key>
```

Payload:

```json
{
  "assignedUserId": "...",
  "assignedUserName": "Reception A",
  "assignedDepartmentKey": "frontdesk",
  "note": "Giao lễ tân xử lý"
}
```

Quyền cần có:

```txt
service:assign
```

## 11. Availability và handover permissions

Availability/handover dùng permission riêng để không trộn với quyền gán việc:

```txt
staff_availability:read
staff_availability:update_self
staff_availability:manage
staff_handover:request
staff_handover:approve
```

- `staff_availability:update_self`: nhân viên tự cập nhật trạng thái/lịch làm việc của mình.
- `staff_availability:read`: quản lý xem workload/availability.
- `staff_availability:manage`: quản lý cập nhật trạng thái/lịch của nhân viên.
- `staff_handover:request`: nhân viên yêu cầu bàn giao hoặc đẩy việc về pool.
- `staff_handover:approve`: quản lý duyệt/từ chối Offwork request; sau này mở rộng cho handover.

Giai đoạn hiện tại mới áp dụng approval cho `Offwork`:

- Staff bấm `Offwork` và nhập lý do.
- Backend tạo availability override trạng thái `pending`.
- Notification event `staff.offwork.approval_requested` được gửi tới manager theo rule hoặc fallback hotel-wide.
- Supervisor duyệt thì request thành `approved` và Offwork mới có hiệu lực.
- Supervisor từ chối thì request thành `rejected`, trạng thái hiện tại không đổi.

## 12. API key scope mới

API key có thêm scope:

```txt
service:assign
```

Default scopes: xem bảng trong `api-key-actors-and-scopes.md` (đã đối chiếu code ngày 2026-12-18).

Lưu ý: theo code hiện tại, **không loại key nào có `service:assign` mặc định**, kể cả `staff_device` và `integration`. Muốn thiết bị gán việc thì admin phải tick thêm scope này. Tablet không cần `service:assign`.

## 13. UI hiện tại

Admin:

- `/notifications`: xem notification inbox và CRUD notification rules.
- `/service-submissions`: hiển thị cột `Người xử lý` nếu submission đã được gán.
- `/hotels/[slug]`: API key scope list có thêm quyền `Gán xử lý dịch vụ`.

Platform/Admin:

- Permission catalog có thêm `service:assign`.
- Permission catalog có thêm nhóm `staff_availability:*` và `staff_handover:*`.
- Role mặc định `hotel_admin`, `frontdesk_staff`, `housekeeping_staff` có quyền `service:assign`.
- Role mặc định `hotel_admin` có quyền xem/quản lý availability và phê duyệt handover.
- Role nhân viên mặc định có quyền tự cập nhật availability và gửi yêu cầu handover.

## 14. Nguyên tắc vận hành

- Khách không cần đăng nhập.
- Tablet/API key tiếp tục định danh thiết bị/kênh phát sinh yêu cầu.
- User/JWT định danh người thao tác nội bộ.
- API key staff/integration vẫn có thể thao tác nếu được cấp scope.
- Mọi thao tác đổi trạng thái hoặc gán xử lý nên ghi event audit.
- Không dùng assignment để tính KPI nặng ở giai đoạn này; chỉ dùng để biết ai/bộ phận nào đang nhận xử lý.

## 15. Hướng mở rộng tiếp theo

Các phần nên làm sau:

- Báo cáo theo user/department khi workflow vận hành đã ổn định.

Đã làm sau khi viết doc này: staff app (`hospitality-staff`, `hospitality-staff-mobile`) để nhân viên nhận việc, đổi trạng thái, thêm note. Báo cáo theo user/bộ phận có ở `/operations-reports`.

## 16. SLA notification escalation

Backend hiện có cron chạy mỗi phút để quét service submissions đang active.

Active statuses:

```txt
submitted
acknowledged
processing
sent
failed
```

Escalation hiện có:

- `service.escalation.unassigned`: quá thời gian gán xử lý mà submission chưa có `assignedUserId` và chưa có `assignedDepartmentKey`.
- `service.escalation.unacknowledged`: quá thời gian phản hồi mà submission vẫn ở trạng thái `submitted`.
- `service.escalation.service_due`: đến giờ phục vụ theo field có role `service_date` + `service_time` hoặc các key fallback như `pickupDate`, `pickupTime`.
- `service.escalation.service_overdue`: quá thời gian phục vụ theo field có role `service_date` + `service_time` hoặc các key fallback như `serviceDate`, `serviceTime`.
- `service.escalation.assignee_unavailable`: submission đã gán user nhưng user đó đang `off_soon` hoặc `offwork`, cần supervisor kiểm tra/chuyển giao nếu cần.

Nguồn SLA:

```json
{
  "metadata": {
    "sla": {
      "enabled": true,
      "assignDueMin": 5,
      "responseDueMin": 10
    }
  }
}
```

Nếu không cấu hình `assignDueMin`, hệ thống dùng fallback bằng `responseDueMin`.

Chống spam:

- Mỗi submission chỉ tạo một marker cho từng loại escalation.
- Marker lưu trong `service_submission_events` với event type tương ứng.
- Nếu marker đã tồn tại, cron sẽ không gửi lại notification cùng loại.

Escalation notification vẫn đi qua cùng rule engine:

- Nếu có `notification_rules` match event escalation, gửi theo rule đó.
- Nếu không có rule match, fallback gửi hotel-wide và department của service để admin/hotel user dễ thấy hơn.

## 17. Hạn chế đã biết (review 2026-12-18)

Chi tiết: [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md) mục C.

- Notification gửi cho bộ phận là 1 dòng, nên trạng thái **đã đọc dùng chung**: một người đọc thì cả bộ phận thấy đã đọc.
- Cron escalation lấy **100 việc cũ nhất** ở trạng thái active, gồm cả `sent`/`failed` có thể tồn mãi. Khi có trên 100 việc cũ, việc mới không được xét SLA.
- Cron chạy trên mọi instance. Chống trùng bằng cách tìm rồi mới ghi, nên chạy nhiều instance sẽ gửi escalation trùng.
- Rule không có điều kiện nào thì khớp mọi event.
- Chỉ có kênh `app`. Kênh cá nhân (Telegram, Zalo, Facebook, `preferredChannel`) lưu trong profile nhưng chưa dùng để gửi.
