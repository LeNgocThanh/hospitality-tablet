# Supervisor View và Wiki Quality

## Mục tiêu

Hai trang này phục vụ lớp quản lý/giám sát:

- `Supervisor View`: nhìn nhanh tình hình vận hành đang nóng.
- `Wiki Quality Dashboard`: kiểm tra sức khỏe tri thức nội bộ và cấu hình service.

## Supervisor View

Trang admin:

```txt
/supervisor
```

Mục tiêu:

- Là radar vận hành realtime/near-realtime cho quản lý trực ca.
- Gom việc đang mở từ service submissions và mini-app đã được gán cho nhân viên.
- Làm nổi bật việc chưa có người nhận, sắp quá SLA, đã quá SLA, quá 15 phút chưa nhận và xử lý quá 60 phút.
- Breakdown nhanh theo bộ phận, dịch vụ/mini-app và nhân sự.
- Hiển thị workload nhân viên theo hotel membership, danh sách việc từng người đang nhận và availability hiện tại.
- Hiển thị yêu cầu Offwork chờ duyệt để quản lý xử lý ngay.

Nguồn dữ liệu:

- `GET /v1/admin/hotels/:slug/service-submissions`
- `GET /v1/admin/hotels/:slug/staff-workload`
- `GET /v1/admin/hotels/:slug/staff-availability`

Nguồn task trong workload:

- `service_submission`
- `food_order`
- `laundry_order`
- `transport_request`
- `maintenance_ticket`

## Metric Supervisor hiện có

- Việc đang mở.
- Chưa nhận.
- Sắp quá SLA.
- Đã quá SLA.
- Quá 15 phút chưa nhận.
- Xử lý trên 60 phút.
- Nhân sự bận/sắp nghỉ/offwork.
- Offwork chờ duyệt.

## Breakdown realtime

Supervisor có ba bảng breakdown:

- Theo bộ phận.
- Theo dịch vụ hoặc mini-app.
- Theo nhân sự.

Mỗi dòng breakdown hiển thị:

- Tổng số việc đang mở.
- Số việc chưa nhận.
- Số việc sắp quá SLA.
- Số việc đã quá SLA.

## SLA trong Supervisor

- Service submission tính hạn từ `service_time` nếu form có field role `service_time`; nếu không có thì dùng `responseDueMin` trong metadata SLA của service.
- Maintenance ticket dùng `completionDueAt` hoặc `responseDueAt`.
- Các mini-app chưa có deadline vẫn hiển thị trong workload/breakdown, nhưng không bị tính sắp/quá SLA.
- Ngưỡng UI sắp quá SLA hiện là còn không quá 30 phút.

Nguyên tắc MVP:

- Trang này không thay thế `/service-submissions`.
- Trang này không thay thế các màn mini-app như `/restaurant`, `/laundry`, `/transport`, `/maintenance`.
- Trang này là màn nhìn nhanh để quản lý phát hiện việc cần can thiệp.
- Thao tác xử lý chi tiết vẫn mở sang nguồn tương ứng.
- Ngưỡng 15 phút và 60 phút đang là ngưỡng UI để cảnh báo nhanh; SLA chính thức vẫn theo cấu hình service.

## Wiki Quality Dashboard

Trang admin:

```txt
/wiki-quality
```

Mục tiêu:

- Kiểm tra Internal RAG có chunk lỗi, trùng, quá ngắn/quá dài, thiếu scope hoặc lỗi encoding.
- Kiểm tra service có thiếu bộ phận phụ trách, thiếu playbook hoặc thiếu SLA.
- Cho quản lý tri thức thấy khu vực cần bổ sung trước khi nhân viên dùng wiki/staff app.

Nguồn dữ liệu:

- `GET /v1/internal-rag/quality`
- `GET /v1/admin/hotels/:slug/services`

Nguyên tắc MVP:

- Chỉ dashboard phát hiện vấn đề, chưa tự sửa dữ liệu.
- Internal RAG vẫn quản trị tại `/internal-knowledge`.
- Playbook/SLA/service vẫn chỉnh tại `/hotels/[slug]`.
- Quality score hiện lấy từ API Internal RAG; service issues là kiểm tra bổ sung ở UI admin.

## Quyền

- `Supervisor View`: cần quyền đọc service và availability, ví dụ `service:read` và `staff_availability:read`.
- `Wiki Quality Dashboard`: cần quyền đọc Internal RAG như `internal_knowledge:read`.

## Hướng mở rộng

- Cho phép cấu hình ngưỡng cảnh báo Supervisor theo khách sạn.
- Thêm drill-down sâu hơn theo department/user/service từ Supervisor.
- Thêm nút mở trực tiếp document/chunk issue trong `/internal-knowledge`.
- Thêm quality checklist riêng cho Playbook theo từng loại service.
