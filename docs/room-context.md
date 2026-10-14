# Room Context cho tablet và mini app

## Mục tiêu

Room Context là ngữ cảnh vị trí gắn với API key của thiết bị. Tính năng này giúp hệ thống biết tablet/mini app đang đại diện cho phòng, bàn hoặc khu vực nào mà chưa cần xây Guest Stay.

Guest thay đổi liên tục nên không lưu guest vào API key. Guest Stay sẽ làm sau bằng module riêng.

## Dữ liệu gắn trên API key

Mỗi API key có thể có `context`:

- `locationType`: `room`, `table`, `lobby`, `public`.
- `roomNumber`: số phòng, ví dụ `402`.
- `tableCode`: mã bàn, ví dụ `A01`.
- `displayLabel`: nhãn hiển thị nội bộ, ví dụ `Tablet phòng 402`.

Nếu không cấu hình context thì tablet/mini app chạy như cũ.

## Luồng sử dụng

- Admin cấu hình context tại `/hotels/[slug]` trong phần API Keys.
- Tablet gọi `/v1/hotel/context` bằng `X-API-Key` để lấy phòng/bàn.
- Khi mở form dịch vụ, tablet tự điền field có role `room_number` hoặc `table_code`.
- Backend vẫn tự bổ sung phòng/bàn nếu payload submit thiếu các field này.
- Food Order nhận context từ URL/API key để gán `tableCode`, `roomNumber` và lưu trong metadata.

## Nguyên tắc

- API key chỉ đại diện cho thiết bị/vị trí, không đại diện cho khách lưu trú.
- Form dịch vụ vẫn có thể cho khách sửa số phòng/bàn nếu cần.
- Guest name, phone, stay dates không tự suy luận từ API key.
- Mini app khác sau này có thể dùng lại `/v1/hotel/context`.
