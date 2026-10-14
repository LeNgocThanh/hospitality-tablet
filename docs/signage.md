# Tablet Signage

Signage là màn hình chờ linh hoạt cho `hospitality-tablet`. Khi tablet không có tương tác quá số giây cấu hình, app sẽ chuyển sang overlay toàn màn hình để chiếu ảnh/video quảng cáo dịch vụ khách sạn.

## Mục tiêu

- Tận dụng tablet khi đang rảnh để quảng bá dịch vụ, tour, nhà hàng, giặt là, đặt xe hoặc khuyến mại.
- Cho khách chạm hoặc nói bất kỳ lúc nào để quay lại chat ngay.
- Cho phép CTA mở URL, service form hoặc mini-app.
- Log sự kiện để sau này đo hiệu quả nội dung quảng cáo.

## Thành phần

- Backend lib `@app/signage`.
- Bảng `signage_content`.
- Tablet endpoint `GET /v1/hotel/signage`.
- Tablet event endpoint `POST /v1/hotel/signage/:id/events`.
- Admin endpoint `/v1/admin/hotels/:slug/signage`.
- Admin page `/signage`.

## Cấu hình hotel

`hotel.settings.signage.idleTimeoutSeconds` quyết định sau bao nhiêu giây không tương tác thì mở signage.

Ví dụ:

```json
{
  "signage": {
    "idleTimeoutSeconds": 60
  }
}
```

## Bảng `signage_content`

Các trường chính:

- `hotelId`: khách sạn áp dụng.
- `title`: tiêu đề đa ngôn ngữ.
- `mediaType`: `image` hoặc `video`.
- `mediaUrl`: URL ảnh/video.
- `thumbnailUrl`: ảnh preview nếu có.
- `durationSeconds`: thời lượng hiển thị mỗi slide.
- `priority`: thứ tự xoay vòng.
- `enabled`: bật/tắt.
- `startsAt`, `endsAt`: khoảng ngày giờ áp dụng.
- `schedule`: ngày trong tuần và khung giờ trong ngày.
- `cta`: hành động khi khách bấm.
- `metadata`: mở rộng sau này.

## Phạm vi hiển thị cá nhân

Signage có thể áp dụng theo 3 mức:

- `all`: nội dung chung cho toàn bộ tablet của khách sạn.
- `api_key`: nội dung riêng cho một hoặc nhiều tablet/API key cụ thể.
- `room`: nội dung riêng cho một hoặc nhiều phòng.

Thông tin này lưu trong `metadata.signageScope`, không cần thêm cột DB mới.

Ví dụ nội dung riêng theo tablet:

```json
{
  "metadata": {
    "signageScope": {
      "type": "api_key",
      "apiKeyIds": ["tablet-api-key-id"]
    }
  }
}
```

Ví dụ nội dung riêng theo phòng:

```json
{
  "metadata": {
    "signageScope": {
      "type": "room",
      "roomNumbers": ["201", "305"]
    }
  }
}
```

Khi tablet lấy playlist, backend dùng API key hiện tại và `apiKey.context.roomNumber` để lọc. Nội dung cá nhân được ưu tiên trước nội dung chung, phù hợp các use case như chúc mừng sinh nhật, honeymoon, VIP guest hoặc thông báo riêng theo phòng.
## CTA
CTA hỗ trợ:

- `url`: mở URL trong modal CTA.
- `service`: mở form dịch vụ theo `serviceKey`.
- `mini_app`: mở mini-app theo `appKey`.
- `none`: không có CTA.

Ví dụ:

```json
{
  "type": "mini_app",
  "label": {
    "vi": "Đặt món ngay",
    "en": "Order now"
  },
  "appKey": "food_order",
  "icon": "🍽️"
}
```

## Tablet behavior

Tablet reset idle timer khi có:

- Touch/click/keyboard.
- Ghi âm voice.
- TTS đang đọc.
- Modal service/CTA/survey đang mở.
- Mini-app gửi `postMessage`.

Khi signage đang mở:

- Chạm vào vùng media sẽ đóng overlay.
- Nút đóng sẽ log `signage_dismissed`.
- Bấm CTA sẽ log `signage_cta_clicked` rồi mở đúng URL/service/mini-app.
- Mỗi nội dung lần đầu hiển thị trong phiên sẽ log `signage_shown`.

## Cloudinary

Admin `/signage` upload media qua Cloudinary.

ENV:

```env
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
CLOUDINARY_SIGNAGE_FOLDER=hospitality/signage
```

Nếu không khai báo `CLOUDINARY_SIGNAGE_FOLDER`, backend fallback về `CLOUDINARY_FOLDER` rồi `hospitality/signage`.

## Analytics

Các event được log vào conversation timeline bằng `AnalyticsService.logConversationEvent`:

- `signage_shown`
- `signage_dismissed`
- `signage_cta_clicked`

Mục tiêu sau này:

- Báo cáo nội dung nào được xem nhiều.
- CTA nào được bấm nhiều.
- So sánh tỷ lệ mở form/mini-app từ signage.

## Scenario idle timeout

Admin type đã dự phòng trigger `idle_timeout`. Giai đoạn hiện tại signage chạy bằng module riêng để đảm bảo tablet idle ổn định và không phụ thuộc LLM/scenario.

Hướng mở rộng:

- Cho phép scenario có trigger `idle_timeout` để tự sinh playlist/CTA động.
- Cho phép campaign dùng chung dữ liệu `signage_content`.
- Thêm rule conflict khi signage CTA trùng service/mini-app/scenario khác.
