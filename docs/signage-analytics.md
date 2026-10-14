# Signage Analytics Spec

## Mục tiêu

Signage analytics đo hiệu quả màn hình chờ trên tablet: nội dung nào được chiếu nhiều, nội dung nào tạo tương tác tốt, tablet/phòng nào có khách bấm CTA và campaign nào nên tiếp tục chạy.

Giai đoạn đầu chỉ cần đủ nhẹ để dùng thực tế:

- Theo dõi `signage_shown`, `signage_dismissed`, `signage_cta_clicked`.
- Báo cáo theo khách sạn, tablet/API key, phòng, nội dung signage và khoảng thời gian.
- Phân biệt nội dung chung với nội dung cá nhân.
- Tính tỷ lệ tương tác CTA để admin biết nội dung nào hiệu quả.

## Dữ liệu hiện có

Tablet đang gọi:

- `GET /v1/hotel/signage` để lấy playlist.
- `POST /v1/hotel/signage/:id/events` để log event.

Backend hiện log event vào conversation timeline qua `AnalyticsService.logConversationEvent`.

Thông tin nên có trong `meta` của event:

```json
{
  "eventType": "signage_shown",
  "signageContentId": "uuid",
  "sourceApiKeyId": "uuid",
  "sourceApiKeyLabel": "caugo_sanh",
  "roomNumber": "402",
  "scopeType": "api_key",
  "ctaType": "mini_app",
  "ctaTarget": "food_order"
}
```

## Sự kiện chuẩn

### `signage_shown`

Ghi khi một nội dung signage được hiển thị trên tablet.

Payload tối thiểu:

- `hotelId`
- `sessionId`
- `signageContentId`
- `sourceApiKeyId`
- `sourceApiKeyLabel`
- `roomNumber`
- `lang`
- `shownAt`

### `signage_dismissed`

Ghi khi khách chạm/nói hoặc bấm đóng để thoát màn hình chờ.

Payload nên có:

- `dismissReason`: `touch`, `voice`, `keyboard`, `close_button`, `mini_app`, `unknown`
- `visibleDurationMs`: thời gian nội dung đã hiện trước khi thoát nếu FE đo được.

### `signage_cta_clicked`

Ghi khi khách bấm CTA từ signage.

Payload nên có:

- `ctaType`: `url`, `service`, `mini_app`
- `ctaTarget`: URL/service key/app key.
- `visibleDurationMs`

## Chỉ số báo cáo

### Tổng quan

- Tổng lượt hiển thị.
- Tổng lượt thoát.
- Tổng lượt bấm CTA.
- CTR = `cta_clicked / shown`.
- Tablet/phòng có tương tác cao nhất.
- Nội dung cá nhân đang chạy.

### Theo nội dung

Mỗi signage content hiển thị:

- Tiêu đề.
- Media type.
- Scope: tất cả/tablet/phòng.
- Lượt hiển thị.
- Lượt bấm CTA.
- CTR.
- Thời lượng xem trung bình nếu có `visibleDurationMs`.
- Lần hiển thị gần nhất.

### Theo tablet/phòng

- Tablet/API key.
- Phòng nếu có.
- Số lượt signage shown.
- Số lượt CTA.
- Nội dung được tương tác nhiều nhất.

### Theo CTA

- CTA type.
- CTA target.
- Số lượt bấm.
- Tỷ lệ bấm.
- Tỷ lệ mở form/mini-app thành công nếu mini-app gửi event submit/cancel sau đó.

## UI đề xuất

Trang admin mới: `/signage/analytics` hoặc tab `Báo cáo` trong `/signage`.

Filter:

- Khách sạn.
- Khoảng thời gian.
- Signage content.
- Scope: tất cả, tablet/API key, phòng.
- Tablet/API key.
- Phòng.
- CTA type.

Các khối chính:

- KPI cards: shown, dismissed, CTA clicks, CTR.
- Bảng hiệu quả theo nội dung.
- Bảng hiệu quả theo tablet/phòng.
- Top CTA.
- Timeline event gần đây để debug.

## API đề xuất

Giai đoạn hiện tại đã triển khai các endpoint admin dưới đây, đọc dữ liệu từ `conversations.meta`:

### `GET /v1/admin/hotels/:slug/signage/analytics/summary`

Query:

- `from`
- `to`
- `contentId`
- `apiKeyId`
- `roomNumber`
- `scopeType`

Response:

```json
{
  "shown": 120,
  "dismissed": 80,
  "ctaClicked": 24,
  "ctr": 0.2,
  "avgVisibleDurationMs": 8500
}
```

### `GET /v1/admin/hotels/:slug/signage/analytics/by-content`

Response:

```json
[
  {
    "contentId": "uuid",
    "title": "Spa Happy Hour",
    "mediaType": "image",
    "scopeType": "all",
    "shown": 80,
    "ctaClicked": 18,
    "ctr": 0.225,
    "lastShownAt": "2026-09-01T09:00:00.000Z"
  }
]
```

### `GET /v1/admin/hotels/:slug/signage/analytics/by-device`

Response:

```json
[
  {
    "apiKeyId": "uuid",
    "apiKeyLabel": "tablet_402",
    "roomNumber": "402",
    "shown": 20,
    "ctaClicked": 5,
    "topContentTitle": "Birthday greeting"
  }
]
```

### `GET /v1/admin/hotels/:slug/signage/analytics/events`

Danh sách event gần đây để debug:

```json
[
  {
    "eventType": "signage_cta_clicked",
    "contentTitle": "Đặt món tối",
    "apiKeyLabel": "tablet_402",
    "roomNumber": "402",
    "createdAt": "2026-09-01T09:00:00.000Z"
  }
]
```

## DB hướng triển khai

Giai đoạn đầu có thể query từ `conversations.meta` vì event đã log vào conversation timeline.

Khi dữ liệu lớn hơn, nên tách bảng riêng:

```sql
CREATE TABLE signage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id varchar NOT NULL,
  signage_content_id uuid NOT NULL,
  event_type varchar NOT NULL,
  session_id varchar,
  api_key_id uuid,
  api_key_label varchar,
  room_number varchar,
  lang varchar,
  scope_type varchar,
  cta_type varchar,
  cta_target varchar,
  dismiss_reason varchar,
  visible_duration_ms int,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
```

Khuyến nghị:

- Giai đoạn dev: đọc từ `conversations` để nhanh.
- Giai đoạn production: ghi song song vào `signage_events` để báo cáo nhanh và không làm nặng bảng hội thoại.

## Liên kết với mini-app/service

Nếu CTA mở service/mini-app, analytics nên nối thêm event sau đó:

- `service_submission.created`
- `food_order.submitted`
- `laundry_order.submitted`
- `transport_request.submitted`
- `maintenance_ticket.submitted`
- `lost_found_case.reported`

Như vậy sau này báo cáo được conversion:

```txt
signage shown → CTA clicked → mini app opened → order/submission created
```

## Nguyên tắc

- Không dùng analytics để tự mở ép form/mini-app; signage chỉ gợi ý.
- Không lưu thông tin nhạy cảm của khách trong signage event.
- Nội dung cá nhân theo phòng/tablet chỉ dùng cho trải nghiệm hiển thị, không thay thế guest stay/PMS.
- Khi có nội dung cá nhân và nội dung chung cùng hợp lệ, tablet ưu tiên chiếu cá nhân trước.

## Hướng mở rộng

- A/B testing CTA.
- Campaign group nhiều signage content.
- Report theo doanh thu gián tiếp từ food-order/laundry/transport.
- Gợi ý tự động: nội dung CTR thấp nên tắt hoặc đổi ảnh/CTA.
- Theo dõi tablet offline/online để biết signage không chạy do thiết bị mất kết nối.
