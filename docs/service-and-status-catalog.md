# Service, Status & Department Catalog

## Mục tiêu

Catalog là lớp danh mục gốc dùng chung toàn hệ thống để tránh mỗi khách sạn tự đặt tên dịch vụ, trạng thái hoặc bộ phận khác nhau cho cùng một nghiệp vụ.

Trang quản trị:

```txt
hospitality-admin /catalogs
```

Hiện có 3 nhóm:

- `Dịch vụ gốc`: định nghĩa loại dịch vụ chuẩn như housekeeping, spa, đặt bàn.
- `Trạng thái gốc`: định nghĩa workflow/status theo domain như `service_submission`, `food_order`.
- `Bộ phận gốc`: định nghĩa bộ phận vận hành như lễ tân, buồng phòng, nhà hàng, kỹ thuật.

## Service Catalog

`service_catalogs` là danh mục dịch vụ chuẩn toàn hệ thống.

Field quan trọng:

- `serviceKey`: mã dịch vụ chuẩn.
- `departmentKey`: bộ phận mặc định cũ, dùng để fallback.
- `departmentKeys`: danh sách bộ phận mặc định phụ trách dịch vụ.
- `name`, `description`: tên/mô tả đa ngôn ngữ.
- `defaultTriggers`, `defaultCta`, `defaultFormSchema`, `defaultMetadata`.
- `statusDomain`, `statusWorkflowKey`.

## Hotel Service Registry

`service_registries` là bản dịch vụ đã áp vào từng khách sạn.

Hotel service nên trỏ về catalog bằng:

- `catalogKey`
- `serviceKey`
- `departmentKeys`
- `statusWorkflowKey`

Một service có thể gán cho nhiều bộ phận. Nếu `departmentKeys` rỗng, service đó không thuộc bộ phận cụ thể nào và chỉ hiển thị khi Staff Inbox chọn `Tất cả bộ phận`.

`departmentKey` vẫn được giữ để tương thích dữ liệu cũ, nhưng logic mới ưu tiên `departmentKeys`.

## Status Catalog

`status_catalogs` là danh mục trạng thái chuẩn theo `domain`.

Domain hiện dùng:

- `service_submission`: yêu cầu dịch vụ khách sạn.
- `food_order`: đơn đặt món.

Mỗi status lưu:

- `domain`, `value`, `label`.
- `group`: `active`, `ended`, `error`.
- `terminal`: trạng thái cuối, FE không cho đổi tiếp.
- `priority`, `color`, `icon`, `metadata`.

## Department Catalog

`department_catalogs` là danh mục bộ phận gốc toàn hệ thống.

Ví dụ seed mặc định:

- `frontdesk`: Lễ tân.
- `housekeeping`: Buồng phòng.
- `restaurant`: Nhà hàng.
- `maintenance`: Kỹ thuật.
- `bell`: Bell/Door.
- `spa`: Spa/Đối tác.
- `all`: Tất cả bộ phận.

Mỗi hotel có bản áp riêng trong `hotel_departments`. Khi vào `/hotels/[slug]`, hệ thống tự seed các department đang bật từ catalog gốc nếu khách sạn chưa có.

Ứng dụng:

- API key `staff_device` chọn `department` từ danh sách department của khách sạn.
- Service registry chọn nhiều `departmentKeys` từ danh sách department của khách sạn.
- Staff Inbox lọc việc theo `departmentKeys`.

## Hạn chế đã biết (review 2026-12-18)

Chi tiết: [hotel-service-registry-review-plan.md](hotel-service-registry-review-plan.md) mục D và [file tổng hợp](review-summary-and-decisions.md) mục 3.1 (Q3: default + ghi đè).

Seed catalog (`ensureDefaultCatalogs`):
- Chạy ở **mọi lần đọc catalog**, kể cả trên mỗi tin nhắn chat.
- Ghi đè chỉnh sửa của admin: permissions và `requiredScopes` của mini-app mặc định, nhãn trạng thái `maintenance_ticket`.
- Mini-app mặc định bị xóa sẽ tự tạo lại.
- URL food-order bị ép về `localhost`.

Mô hình catalog:
- Status catalog và mini-app catalog chưa có lớp riêng cho từng khách sạn.
- `hotel_departments` là bản sao, không phải ghi đè. Khách sạn xóa hết bộ phận thì bộ phận mặc định được tạo lại.
- Trạng thái yêu cầu dịch vụ đang ghi cứng trong code. `status_catalogs` mới dùng để hiển thị, chưa dùng để kiểm soát chuyển trạng thái.
- Hotel admin có `catalog:manage` sửa được catalog gốc của toàn platform (RBAC B4).

## Quy tắc phát triển

- Tạo dịch vụ/trạng thái/bộ phận gốc trong `/catalogs` trước, sau đó áp vào khách sạn.
- Không hardcode service/status/department trong UI nếu có thể lấy từ DB.
- Dữ liệu cũ thiếu `catalogKey` vẫn fallback về `serviceKey`.
- Dữ liệu cũ thiếu `departmentKeys` vẫn fallback qua `departmentKey` hoặc metadata.
- Khi thêm mini-app mới, tạo `statusDomain` riêng nếu workflow khác `service_submission`.
