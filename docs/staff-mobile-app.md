# Hospitality Staff Mobile

## Mục tiêu

`hospitality-staff-mobile` là app mobile thật sự cho nhân viên, chạy bằng Expo + React Native + TypeScript + NativeWind.

App này không thay thế ngay `hospitality-staff` web app. Giai đoạn đầu hai app chạy song song:

- Web staff app vẫn là bản đầy đủ nhiều thao tác.
- Mobile staff app ưu tiên thao tác nhanh trên điện thoại: đăng nhập, xem inbox, lọc việc, nhận việc.

## Công nghệ

- Expo SDK 54 để tương thích Expo Go `54.x`.
- React Native 0.81.5.
- TypeScript.
- NativeWind để viết UI mobile bằng utility class.
- `@react-native-async-storage/async-storage` để lưu JWT staff.
- Axios gọi backend gateway.

## Cấu trúc

```txt
hospitality-staff-mobile/
├─ App.tsx
├─ app.json
├─ babel.config.js
├─ metro.config.js
├─ tailwind.config.js
├─ global.css
├─ nativewind-env.d.ts
├─ src/
│  ├─ api/client.ts
│  └─ lib/format.ts
└─ .env.example
```

## Luồng đã có

- Đăng nhập bằng `/v1/auth/login`.
- Lưu token vào AsyncStorage.
- Lấy thông tin user bằng `/v1/auth/me`.
- Lấy staff inbox bằng `/v1/staff/me/inbox`.
- Lấy availability bằng `/v1/staff/me/availability`.
- Lấy attendance hôm nay bằng `/v1/staff/me/attendance/today`.
- Lấy lịch sử chấm công bằng `/v1/staff/me/attendance/history`.
- Chọn khách sạn khi user có quyền ở nhiều khách sạn.
- Filter nhanh: đang mở, của tôi, SLA, đã xong.
- Tab thông báo: xem notification chưa đọc, đánh dấu đã đọc.
- Tab sổ tay: hỏi Internal RAG theo khách sạn đang chọn.
- Card công việc có mở rộng để xem session/tablet, nội dung order/mini-app và playbook nếu service có cấu hình.
- Có màn chi tiết riêng cho từng việc:
  - Xem thông tin đầy đủ hơn theo loại nghiệp vụ.
  - Xem timeline đầy đủ nếu payload inbox có events.
  - Xem ảnh/chứng từ dạng grid.
  - Chọn trạng thái tiếp theo bằng chip.
  - Nhập note xử lý.
  - Upload ảnh chứng từ cho maintenance và Lost & Found bằng `expo-image-picker`.
- Detail theo loại việc:
  - Transport: loại đặt xe, khách/phòng, điểm đón/trả, giờ đón, chuyến bay, khách/hành lý, xe, tài xế, giá/chi phí.
  - Maintenance: mã phiếu, vị trí đúng theo `locationType`, thiết bị, người báo, hạn phản hồi/hoàn thành, mô tả lỗi, worklog gần nhất, vật tư, ảnh/timeline tóm tắt.
  - Lost & Found: loại hồ sơ, đồ vật, khách, vị trí, bộ phận, mô tả, task liên quan và ảnh tóm tắt.
- Nhận việc nhanh theo service submission, food order, laundry order, transport request, maintenance ticket và Lost & Found case.
- Chấm công:
  - `Vào ca` dùng GPS và ảnh nếu khách sạn bắt buộc.
  - `Ra ca` dùng cùng logic GPS/ảnh và đồng bộ offwork theo backend.
  - Tab `Chấm công` hiển thị lịch sử vào ca/ra ca gần đây, ảnh chụp, tọa độ, độ chính xác GPS và khoảng cách tới khách sạn.
  - App dùng `expo-location` và `expo-image-picker`.

## Chạy local

```bash
pnpm --dir hospitality-staff-mobile install
pnpm --dir hospitality-staff-mobile start
```

Nếu chạy trên điện thoại thật, không dùng `localhost` cho `EXPO_PUBLIC_API_URL`. Hãy dùng IP LAN của máy chạy backend, ví dụ:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.10:3000
```

## Ghi chú thiết kế

- Mobile app không dùng `packages/ui` web vì React Native cần primitive riêng.
- NativeWind là lớp style chính cho mobile.
- Logic nghiệp vụ vẫn dùng các endpoint staff hiện có, không tạo workflow mới.
- Các thao tác upload ảnh cơ bản cho maintenance/Lost & Found đã có; chat khách, duyệt offwork, dispatch transport chi tiết sẽ nối dần sau khi màn chi tiết mobile ổn định.

## Hướng tiếp theo

- Màn chi tiết công việc.
- Quick report bằng text/voice.
- Push notification Expo.
- Offline queue cho thao tác khi mạng yếu.
- Profile/đổi mật khẩu/avatar.
- Deep link từ notification vào đúng việc.
