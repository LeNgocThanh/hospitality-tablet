# Staff Attendance

## Mục tiêu

Chấm công trên Staff Mobile bằng GPS và ảnh theo cấu hình từng khách sạn.

## Cấu hình khách sạn

Cấu hình nằm trong admin khách sạn: `/hotels/[slug]` → tab `Cài đặt` → khối `Chấm công bằng GPS`.

Không cấu hình phần này ở Platform Admin vì đây là chính sách vận hành riêng của từng khách sạn.

Trong hotel settings có `attendance`:

```json
{
  "enabled": true,
  "latitude": 21.028511,
  "longitude": 105.804817,
  "allowedRadiusMeters": 100,
  "maxAccuracyMeters": 100,
  "requireCheckInPhoto": true,
  "requireCheckOutPhoto": true,
  "timezone": "Asia/Ho_Chi_Minh"
}
```

Ý nghĩa:

- `enabled`: bật/tắt chấm công.
- `latitude`, `longitude`: tọa độ khách sạn.
- `allowedRadiusMeters`: bán kính cho phép chấm công.
- `maxAccuracyMeters`: sai số GPS tối đa chấp nhận.
- `requireCheckInPhoto`: bắt buộc chụp ảnh khi vào ca.
- `requireCheckOutPhoto`: bắt buộc chụp ảnh khi ra ca.
- `timezone`: múi giờ tính ngày công.

Admin có nút `Lấy từ tọa độ thời tiết` để copy nhanh `weatherLat/weatherLng` sang tọa độ chấm công nếu khách sạn dùng chung một vị trí.

## Backend

Entity mới:

- `staff_attendance_records`

Endpoint staff:

- `GET /v1/staff/me/attendance/today`
- `GET /v1/staff/me/attendance/history`
- `POST /v1/staff/me/attendance/check-in`
- `POST /v1/staff/me/attendance/check-out`

Các endpoint dùng JWT staff và permission hiện tại `staff_availability:update_self`.

## Luồng

```txt
Staff bấm Vào ca/Ra ca
→ Mobile xin quyền GPS
→ Nếu setting bắt buộc ảnh thì mở camera
→ Mobile gửi latitude/longitude/accuracy + ảnh nếu có
→ Backend tính khoảng cách tới tọa độ khách sạn
→ Nếu trong bán kính và GPS đủ chính xác thì lưu attendance record
→ Check-in sync availability sang available
→ Check-out sync availability sang offwork theo logic offwork cũ
```

## Cloudinary

Ảnh chấm công dùng Cloudinary env chung:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `CLOUDINARY_TIMEKEEPING_FOLDER=timekeeping_images`

Nếu không có `CLOUDINARY_TIMEKEEPING_FOLDER`, backend fallback về `CLOUDINARY_ATTENDANCE_FOLDER`, sau đó là `CLOUDINARY_FOLDER`, cuối cùng là `timekeeping_images`.

## Mobile

`hospitality-staff-mobile` dùng:

- `expo-location` để lấy GPS.
- `expo-image-picker` camera mode để chụp ảnh.

Staff mobile hiển thị nút:

- `Vào ca`
- `Ra ca`
- Tab `Chấm công` để xem lịch sử vào ca/ra ca gần đây, ảnh chụp, tọa độ, độ chính xác GPS và khoảng cách tới khách sạn.

Nếu khách sạn chưa bật attendance, app hiển thị ghi chú “Chấm công GPS chưa bật cho khách sạn này”.

## Lưu ý vận hành

- Backend không tin client tự tính khoảng cách; backend luôn tính lại `distanceMeters`.
- Nên kiểm tra `accuracyMeters`; GPS trong nhà có thể sai nhiều.
- Check-out hiện tạo offwork theo logic cũ, nên nếu khách sạn đang yêu cầu duyệt offwork thì manager vẫn nhận notification duyệt.
- Sau này có thể mở rộng nhiều điểm chấm công cho một khách sạn.
