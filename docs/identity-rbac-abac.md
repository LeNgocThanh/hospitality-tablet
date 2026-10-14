# Identity, RBAC & ABAC

Identity layer là nền cho user thật, staff app và phân quyền an toàn hơn API key tạm.

## Mục tiêu

- User đăng nhập bằng JWT.
- Refresh token lưu hash trong DB và rotate khi refresh.
- Role/permission theo RBAC.
- Scope dữ liệu theo hotel/department theo ABAC nhẹ.
- API key vẫn dùng cho tablet/integration và staff device trong giai đoạn đầu.

## Entity hiện tại

- `identity_users`: user đăng nhập.
- `identity_roles`: role template hoặc role theo hotel.
- `hotel_user_memberships`: user thuộc hotel nào, role/quyền/bộ phận nào.
- `identity_refresh_tokens`: refresh token hash, revoke, expiry.

## Auth flow

```txt
POST /v1/auth/login
→ accessToken 30 phút
→ refreshToken 30 ngày

POST /v1/auth/refresh
→ rotate refresh token
→ cấp accessToken mới

POST /v1/auth/logout
→ revoke refresh token nếu truyền kèm
```

Admin env-login cũ vẫn giữ ở:

```txt
POST /v1/admin/login
```

Token env-admin có quyền platform để không phá admin hiện tại.

## Permission catalog

Permission catalog gồm 2 nguồn:

- Core permissions trong backend, ví dụ `platform:manage`, `user:create`, `service:status:update`.
- Mini-app permissions sinh từ `mini_app_catalogs.permissions`.

Food-order dùng namespace mini app:

- `miniapp:food_order:read`
- `miniapp:food_order:create`
- `miniapp:food_order:status:update`
- `miniapp:food_order:payment:update`
- `miniapp:food_order:manage`

Các quyền legacy `order:*` chỉ còn được backend chấp nhận tạm thời cho API key/role cũ, không còn hiển thị trong permission catalog mới.

Khi tạo mini app mới, khai báo permissions ngay trong Mini App Catalog:

```json
{
  "guestScopes": ["miniapp:spa_booking:create", "miniapp:spa_booking:read"],
  "staffScopes": ["miniapp:spa_booking:read", "miniapp:spa_booking:status:update"],
  "adminScopes": ["miniapp:spa_booking:manage"]
}
```

Backend sẽ tự merge các permission này vào `/v1/platform/permissions`, vì vậy màn `/roles` của Platform App sẽ tự thấy quyền mới để tick.

Nếu mini app chưa khai báo gì, backend vẫn sinh tối thiểu:

- `miniapp:<appKey>:read`
- `miniapp:<appKey>:manage`

## RBAC

Role mặc định seed khi backend start:

- `hotel_admin`
- `frontdesk_staff`
- `restaurant_staff`
- `cashier`
- `housekeeping_staff`

Role có thể được tạo/sửa/tắt/xóa trong Platform App `/roles`.

## ABAC scope

Backend kiểm tra thêm:

- User có active membership trong hotel không.
- User có permission cần thiết không.
- User chỉ được gán permission không lớn hơn quyền mình có.
- User chỉ được gán department nằm trong phạm vi mình quản lý.
- Env admin/platform admin được bypass giới hạn hotel/department.

## Hotel user APIs

Các API nhẹ cho admin từng khách sạn:

```txt
GET    /v1/admin/hotels/:slug/users
POST   /v1/admin/hotels/:slug/users
PATCH  /v1/admin/hotels/:slug/users/:userId
DELETE /v1/admin/hotels/:slug/users/:userId
GET    /v1/admin/roles
```

Nguyên tắc:

- Hotel admin chỉ quản lý user trong hotel scope.
- Không được cấp quyền lớn hơn quyền hiện có.
- Không được cấp department ngoài phạm vi quản lý.
- Nếu user thuộc nhiều khách sạn, API hotel chỉ tác động membership của hotel hiện tại.

## Việc chưa làm

- App `hospitality-staff` riêng.
- User actor gắn sâu vào tất cả service/order audit.
- MFA, password reset email, lockout sau nhiều lần sai mật khẩu.
