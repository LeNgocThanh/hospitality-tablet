# Platform Admin App

`hospitality-platform-admin` là app riêng cho quản trị cấp nền tảng, tách khỏi `hospitality-admin`.

## Mục tiêu

- Quản lý identity/user/role/permission cấp hệ thống.
- Quản lý khách sạn ở cấp platform: tạo, sửa, ẩn mềm và khôi phục.
- Quản lý catalog gốc dùng chung như department catalog và mini-app catalog.
- Giữ `hospitality-admin` tập trung vào vận hành từng khách sạn.

## Chạy local

```bash
cd hospitality-platform-admin
pnpm install
pnpm run dev
```

Mặc định:

```txt
http://localhost:3010
```

Biến môi trường:

```env
NEXT_PUBLIC_API_URL=http://localhost:3000
```

## Login

App hỗ trợ 2 chế độ:

- `User`: dùng identity mới qua `/v1/auth/login`, đăng nhập bằng username, email hoặc phone.
- `Env admin`: dùng admin cũ qua `/v1/admin/login` để bootstrap khi chưa có user đầu tiên.

## Trang hiện có

- `/`: tổng quan platform.
- `/users`: tạo/sửa user platform không bắt buộc thuộc khách sạn; gán user vào một hoặc nhiều khách sạn bằng membership riêng.
- `/roles`: CRUD role template, chọn permission bằng checkbox.
- `/hotels`: tạo, sửa, ẩn mềm và khôi phục khách sạn.
- `/departments`: CRUD department catalog gốc.
- `/mini-apps`: CRUD mini-app catalog gốc bằng form thân thiện; cấu hình identity, launch, trigger, workflow, department, permission, context, event, inbox/report mapping, SLA, notification, escalation, payment và UI metadata mà không bắt nhập JSON thô.
- `/permissions`: xem permission catalog backend đang hiểu.

## Ranh giới với Hospitality Admin

Platform App:

- Users toàn platform.
- Roles.
- Permission catalog.
- Hotels CRUD và soft delete.
- Department catalog gốc.
- Mini App catalog gốc.
- Sau này: invite/reset password, MFA, policy.

Hospitality Admin:

- Xem danh sách khách sạn đang hoạt động.
- Quản lý API key theo khách sạn.
- Knowledge/RAG.
- Scenarios.
- Live APIs.
- Service Registry.
- Restaurant/Food-order config.
- Guest Inbox.
- Service Submissions/Audit.

`hospitality-admin` không còn tạo/sửa/xóa khách sạn. Endpoint admin tạo/ẩn khách sạn trả `403` để tránh thao tác nhầm; thao tác này phải đi qua Platform App.

## Backend APIs liên quan

```txt
POST   /v1/auth/login
POST   /v1/auth/refresh
POST   /v1/auth/logout
GET    /v1/auth/me
GET    /v1/platform/permissions
GET    /v1/platform/users
POST   /v1/platform/users
PATCH  /v1/platform/users/:userId
POST   /v1/platform/users/:userId/memberships
PATCH  /v1/platform/users/:userId/memberships/:hotelId
DELETE /v1/platform/users/:userId/memberships/:hotelId
GET    /v1/platform/roles
POST   /v1/platform/roles
PATCH  /v1/platform/roles/:id
DELETE /v1/platform/roles/:id
GET    /v1/platform/hotels
POST   /v1/platform/hotels
PUT    /v1/platform/hotels/:slug
DELETE /v1/platform/hotels/:slug
GET    /v1/platform/department-catalogs
POST   /v1/platform/department-catalogs
PUT    /v1/platform/department-catalogs/:id
DELETE /v1/platform/department-catalogs/:id
GET    /v1/platform/mini-app-catalogs
POST   /v1/platform/mini-app-catalogs
PUT    /v1/platform/mini-app-catalogs/:id
DELETE /v1/platform/mini-app-catalogs/:id
GET    /v1/admin/hotels
GET    /v1/admin/hotels/:slug
GET    /v1/admin/hotels/:slug/api-keys
POST   /v1/admin/hotels/:slug/api-keys
PUT    /v1/admin/api-keys/:id
DELETE /v1/admin/api-keys/:id
```

## Ghi chú user platform

- User platform có thể có `platformPermissions` trực tiếp, ví dụ `platform:manage`.
- User platform có `username` để đăng nhập ổn định; email/phone có thể để trống hoặc dùng thêm làm định danh đăng nhập.
- Form tạo/sửa user chỉ hiển thị quyền cấp platform; form gán membership khách sạn chỉ hiển thị quyền vận hành theo khách sạn.
- User có thể không thuộc khách sạn nào nhưng vẫn quản trị platform nếu có quyền platform.
- Membership khách sạn chỉ dùng để cấp quyền vận hành trong từng hotel cụ thể.
- Chọn `all` trong departments nghĩa là user có scope toàn bộ bộ phận của khách sạn đó; UI xử lý `all` như lựa chọn độc quyền, không tick cùng bộ phận lẻ.
- Nếu user đã có membership ở khách sạn, form membership sẽ load quyền hiện có và nút lưu sẽ cập nhật thay vì tạo mới.

## Việc chưa làm

- Invite/reset password.
- User detail page.
- MFA/password policy/lockout.
