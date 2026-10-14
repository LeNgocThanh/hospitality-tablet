# Expense Approvals / Duyệt chi phí

Module này gom chi phí phát sinh từ các nghiệp vụ như bảo trì, service có phí, laundry hoặc food-order vào một sổ chi phí chung. Giai đoạn đầu đang nối trực tiếp với maintenance worklog.

## Nguyên lý

- Mỗi phát sinh chi phí được lưu thành `expense_records`.
- Nếu tổng chi phí dưới ngưỡng tự duyệt, record chuyển `auto_approved`.
- Nếu vượt ngưỡng hoặc worklog yêu cầu duyệt, hệ thống tạo `expense_approval_requests` ở trạng thái `pending`.
- Khi quản lý duyệt/từ chối, toàn bộ expense records thuộc request được cập nhật theo quyết định.
- Với maintenance, quyết định duyệt chi phí được ghi ngược về timeline ticket để không mất ngữ cảnh sửa chữa.

## Bảng dữ liệu

- `expense_records`: từng dòng chi phí vật tư/công/nhà cung cấp/dịch vụ.
- `expense_approval_requests`: phiếu duyệt gom nhiều dòng chi phí cùng một nguồn.

SQL tạo bảng:

- `docs/expense-approvals.sql`

## Nguồn chi phí

`sourceType` hiện quy hoạch:

- `maintenance_ticket`
- `service_submission`
- `laundry_order`
- `food_order`
- `other`

Giai đoạn hiện tại đã tự tạo chi phí từ `maintenance_ticket_events` khi worklog có `materials` hoặc `laborItems`.

## Cấu hình policy theo khách sạn

Policy nằm trong `hotel.settings.expenseApprovalPolicy` và chỉnh được ở admin:

- Vào `/hotels/[slug]`.
- Chọn tab `Cài đặt`.
- Khối `Duyệt chi phí`.

Các field:

- `enabled`: bật/tắt policy tự động. Khi tắt, hệ thống chỉ tạo phiếu duyệt nếu worklog đánh dấu bắt buộc duyệt.
- `autoApproveBelow`: mốc tham chiếu chi phí nhỏ được tự duyệt.
- `managerApprovalFrom`: từ số tiền này trở lên sẽ tạo phiếu chờ quản lý duyệt.
- `financeApprovalFrom`: mốc tài chính để sau này mở rộng nhiều cấp duyệt/kế toán.
- `currency`: tiền tệ mặc định.

## Chính sách mặc định

Mặc định khi chưa có cấu hình riêng:

- Dưới `200.000 VND`: tự duyệt.
- Từ `200.000 VND`: cần quản lý duyệt.
- Từ `1.000.000 VND`: đánh dấu ngưỡng tài chính để sau này mở rộng nhiều cấp duyệt.

Các ngưỡng này đang được lưu trong `approvalPolicy` snapshot để sau này thay đổi policy không làm lệch dữ liệu cũ.

## API admin

Theo từng khách sạn:

- `GET /v1/admin/hotels/:slug/expenses`
- `GET /v1/admin/hotels/:slug/expense-approvals`
- `PATCH /v1/admin/hotels/:slug/expense-approvals/:id/decision`
- `GET /v1/admin/hotels/:slug/expenses/reports/summary`

## UI admin

Trang:

- `/expense-approvals`

Chức năng:

- Tab duyệt chi phí: xem phiếu chờ duyệt, duyệt hoặc từ chối kèm ghi chú.
- Tab sổ chi phí: xem tất cả dòng chi phí theo nguồn/trạng thái/thời gian.
- Tab báo cáo: tổng chi phí đã ghi nhận, đang chờ duyệt và breakdown theo trạng thái/nhóm/nguồn.

## Quyền

- `expense_approval:read`
- `expense_approval:request`
- `expense_approval:approve`
- `expense_approval:reject`
- `expense_approval:manage`

Hotel admin có đủ quyền. Maintenance staff chỉ có quyền tạo yêu cầu chi phí qua worklog, không tự duyệt.

## Mở rộng sau

- Cấu hình policy duyệt theo khách sạn, bộ phận, loại chi phí.
- Nhiều cấp duyệt: trưởng bộ phận, quản lý khách sạn, kế toán.
- Nối service/laundry/food-order có phí vào chung sổ chi phí.
- Export báo cáo chi phí theo tháng/quý/năm.
- Gửi notification riêng khi có phiếu chờ duyệt hoặc bị từ chối.
