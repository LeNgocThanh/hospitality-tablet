# Scenario Flow

Scenario là lớp cấu hình kịch bản hội thoại theo từng khách sạn. Nó dùng để thêm logic hội thoại, quảng cáo, CTA, video, URL, template trả lời hoặc mở form dịch vụ khi câu hỏi của khách khớp điều kiện.

Scenario không phải nguồn dữ liệu chính cho mọi thứ. Nếu dữ liệu đã có API sống như thời tiết, tỷ giá, menu nhà hàng, trạng thái service/order thì nên ưu tiên Live API/mini-app/service trước, scenario chỉ làm CTA hoặc bổ sung lời dẫn.

## 1. Scenario dùng khi nào?

Nên dùng scenario khi cần:

- Dẫn khách tới nội dung quảng bá: tour, spa, nhà hàng, khuyến mãi.
- Gắn CTA vào câu trả lời: mở web, xem video, gọi điện, mở bản đồ, đặt dịch vụ.
- Chạy một chuỗi action có thứ tự, ví dụ set biến URL rồi append CTA.
- Điều chỉnh câu trả lời theo ngữ cảnh đã có RAG/LLM.
- Mở form dịch vụ từ một kịch bản đã match rõ.
- Tạo kịch bản theo khung giờ hoặc theo ngôn ngữ.

Không nên dùng scenario khi:

- Câu hỏi cần dữ liệu realtime: thời tiết, thời gian, tỷ giá, menu hôm nay.
- Nghiệp vụ đã có mini-app riêng: food-order, spa booking, tour booking sau này.
- Mục tiêu chính là nhận form dịch vụ đơn giản: ưu tiên Service Registry.
- Trigger quá rộng như `giá`, `ngày`, `dịch vụ`, `menu`, vì dễ làm bot chạy sai nhánh.

## 2. Vị trí trong pipeline chat

Luồng chat thật hiện tại:

```txt
Khách chat/voice
→ STT nếu là voice
→ Normalize transcript nếu cần
→ Detect language/preferred language
→ Lưu lượt khách vào conversation/lifecycle
→ Dynamic facts nếu match rõ
   → time/date/weather/FX/restaurant menu trả thẳng
   → nếu đã trả dynamic thì scenario không chạy trong lượt đó
→ RAG search
→ LLM sinh câu trả lời nền
→ Scenario matcher tìm kịch bản phù hợp
→ Scenario executor chạy actions theo priority
→ Trả finalText + CTAs về tablet
→ TTS đọc câu trả lời
→ Lưu conversation, webhook, survey queue
```

Trong dry-run của Bot Quality, scenario vẫn được gọi để kiểm tra câu trả lời gần giống chat thật, nhưng không tạo conversation/lifecycle/service/order thật.

## 3. Nguyên lý matching

Backend lấy các scenario đang bật theo `hotelId`, có cache 60 giây theo khách sạn. Khi tạo/sửa/xóa/toggle/reorder, cache của khách sạn đó bị invalidate.

Một scenario chỉ được đưa vào match khi:

- `isActive = true`.
- `hotelId` đúng khách sạn đang chat.
- `langs` rỗng hoặc có chứa ngôn ngữ hiện tại.
- `timeRange` rỗng hoặc thời gian hiện tại nằm trong khung giờ cấu hình.

Sau đó matcher kiểm tra các trigger:

- `keyword`: so khớp từ/cụm từ sau khi normalize bỏ dấu, lowercase.
- `llm_intent`: gọi LLM offline/Ollama để phân loại intent nếu cần.
- `rag_category`: match nếu RAG chunks hiện tại có category tương ứng.
- `always`: luôn match, chỉ nên dùng cho fallback có kiểm soát.

`triggerMode` quyết định cách gom trigger:

- `any`: chỉ cần một trigger đúng là scenario match.
- `all`: tất cả trigger phải đúng.

Khi nhiều scenario match, hệ thống chạy theo `priority` tăng dần. Số nhỏ hơn nghĩa là ưu tiên cao hơn. Nếu scenario có `stopOnMatch = true`, executor dừng và không chạy các scenario priority thấp hơn.

## 4. LLM Intent guard

`llm_intent` giúp hiểu câu văn tự nhiên tốt hơn keyword, nhất là sau STT. Tuy nhiên nó cũng dễ match nhầm nếu prompt hoặc intent quá rộng.

Hiện matcher có các guard quan trọng:

- Confidence mặc định khoảng `0.72`, có thể override bằng `minConfidence`.
- Travel/tour chỉ match khi câu có tín hiệu rõ như `du lịch`, `tour`, `tham quan`, `travel`, `trip`, `sightseeing`, `旅行`, `観光`.
- Room price chỉ match khi có cả tín hiệu phòng và giá.
- FX chỉ match khi có tín hiệu đổi tiền/tỷ giá hoặc có ít nhất 2 mã tiền tệ.
- LLM phải trả JSON hợp lệ, nếu parse lỗi thì bỏ qua intent.

Khuyến nghị:

- Luôn kết hợp `llm_intent` với keyword/domain guard rõ nếu scenario có tác động mạnh.
- Không đặt intent name quá chung như `service_inquiry`, `price_inquiry`.
- Dùng Routing Test Center và Bot Quality để kiểm tra câu dài/STT lỗi.

## 5. Execution actions

Actions chạy tuần tự, action sau có thể dùng dữ liệu từ action trước qua `variables`.

### `set_variable`

Gán biến để dùng ở action sau.

Ví dụ:

```json
{
  "type": "set_variable",
  "variables": {
    "tour_url": "https://lapassion.vn/la-passion-travel/",
    "video_url": "https://www.youtube.com/watch?v=..."
  }
}
```

### `inject_template`

Chèn template vào câu trả lời.

`position` hỗ trợ:

- `before_response`
- `after_response`
- `replace_response`

Template hỗ trợ biến:

- `{{user_text}}`
- `{{bot_text}}`
- `{{lang}}`
- `{{hotel_id}}`
- `{{session_id}}`
- biến từ `set_variable`

### `append_cta`

Thêm CTA để tablet mở URL/video/booking/phone/map.

CTA label là object đa ngôn ngữ. Tablet lấy label theo ngôn ngữ đang dùng, nếu thiếu thì fallback sang ngôn ngữ có dữ liệu.

Ví dụ:

```json
{
  "type": "append_cta",
  "ctas": [
    {
      "type": "video",
      "icon": "🎬",
      "label": {
        "vi": "Xem video tour",
        "en": "Watch tour video"
      },
      "url": "{{video_url}}"
    }
  ]
}
```

### `open_service_form`

Tạo CTA dạng `service://serviceKey` để tablet mở form dịch vụ tương ứng trong Service Registry.

Ví dụ:

```json
{
  "type": "open_service_form",
  "serviceKey": "airport_transfer",
  "label": {
    "vi": "Đặt xe sân bay",
    "en": "Book airport transfer"
  }
}
```

### `rag_search`

Tìm thêm RAG chunks theo category rồi đưa vào context cho các action sau.

Lưu ý: nếu domain đã có API sống thì không nên dùng RAG để trả dữ liệu realtime.

### `llm_generate`

Gọi LLM để sinh lại câu trả lời theo `systemPrompt`, context RAG và user text.

Executor có bước cố gắng ép một ngôn ngữ duy nhất: nếu target không phải English mà câu trả lời bị trộn tiếng Anh, hệ thống gọi LLM rewrite lại về ngôn ngữ target.

### `webhook_call`

Gọi webhook/API ngoài, mặc định `POST`, timeout 5 giây. Nếu response là object, backend merge vào `variables` cho action sau.

Action hỗ trợ 2 cách cấu hình:

- Chọn `webhookId` từ registry nội bộ trong trang Webhooks.
- Nhập `url` fallback thủ công nếu chưa có webhook trong registry.

Khuyến nghị chọn webhook từ registry để tránh nhập sai URL và để admin quản lý endpoint tập trung hơn. Không nên dùng webhook trong scenario cho nghiệp vụ bắt buộc thành công. Các nghiệp vụ quan trọng nên tách thành module/API riêng có retry/audit rõ.

## 6. Cấu trúc DB

Entity chính: `Scenario`

Bảng: `scenarios`

| Cột | Kiểu | Ý nghĩa |
| --- | --- | --- |
| `id` | uuid | Khóa chính |
| `hotelId` | string | Khách sạn sở hữu scenario |
| `name` | string | Tên kịch bản |
| `description` | string nullable | Mô tả |
| `isActive` | boolean | Bật/tắt scenario |
| `priority` | number | Thứ tự ưu tiên, số nhỏ chạy trước |
| `triggers` | jsonb | Danh sách trigger |
| `triggerMode` | string | `any` hoặc `all` |
| `actions` | jsonb | Danh sách action chạy tuần tự |
| `langs` | simple-array nullable | Danh sách ngôn ngữ áp dụng, rỗng là tất cả |
| `timeRange` | jsonb nullable | Khung giờ hoạt động |
| `stopOnMatch` | boolean | Dừng các scenario sau khi match |
| `matchCount` | number | Số lần match |
| `lastMatchedAt` | date nullable | Lần match gần nhất |
| `createdAt` | date | Ngày tạo |
| `updatedAt` | date | Ngày cập nhật |

Index hiện có:

- `hotelId`
- `hotelId + isActive + priority`

Entity versioning: `ScenarioVersion`

Bảng: `scenario_versions`

| Cột | Kiểu | Ý nghĩa |
| --- | --- | --- |
| `id` | uuid | Khóa chính |
| `scenarioId` | string | Scenario được snapshot |
| `hotelId` | string | Khách sạn sở hữu scenario |
| `scenarioName` | string | Tên scenario tại thời điểm snapshot |
| `versionNo` | number | Số version tăng dần theo scenario |
| `source` | string | Nguồn tạo version: `create`, `update`, `delete`, `import`, `rollback`, `manual` |
| `snapshot` | jsonb | Toàn bộ cấu hình scenario có thể rollback |
| `createdAt` | date | Thời điểm snapshot |

Version được tạo tự động khi tạo/sửa/xóa/import/rollback scenario. Khi rollback, hệ thống lưu snapshot hiện tại trước rồi mới ghi đè cấu hình từ version đã chọn.

Ví dụ JSON trigger:

```json
[
  {
    "type": "keyword",
    "keywords": ["du lịch", "tour", "travel"],
    "langs": ["vi", "en"],
    "matchAll": false
  },
  {
    "type": "llm_intent",
    "intentNames": ["travel_inquiry", "tour_booking"],
    "minConfidence": 0.78
  }
]
```

Ví dụ JSON action:

```json
[
  {
    "type": "set_variable",
    "variables": {
      "tour_url": "https://lapassion.vn/la-passion-travel/"
    }
  },
  {
    "type": "inject_template",
    "position": "after_response",
    "templates": {
      "vi": "Bạn có thể xem thêm tour tại {{tour_url}}",
      "en": "You can see more tours at {{tour_url}}"
    }
  },
  {
    "type": "append_cta",
    "ctas": [
      {
        "type": "booking",
        "icon": "📋",
        "label": {
          "vi": "Đặt tour ngay",
          "en": "Book tour now"
        },
        "url": "{{tour_url}}"
      }
    ]
  }
]
```

## 7. API quản trị

Base path:

```txt
/v1/admin/hotels/:slug/scenarios
```

Quyền:

- Đọc: `scenario:read`
- Tạo/sửa/xóa/import/export quản trị: `scenario:manage`

Endpoints chính:

- `GET /v1/admin/hotels/:slug/scenarios`
- `POST /v1/admin/hotels/:slug/scenarios`
- `PUT /v1/admin/hotels/:slug/scenarios/:id`
- `DELETE /v1/admin/hotels/:slug/scenarios/:id`
- `PATCH /v1/admin/hotels/:slug/scenarios/:id/toggle`
- `GET /v1/admin/hotels/:slug/scenarios/:id/versions`
- `POST /v1/admin/hotels/:slug/scenarios/:id/versions/:versionId/rollback`
- `POST /v1/admin/hotels/:slug/scenarios/reorder`
- `POST /v1/admin/hotels/:slug/scenarios/:id/clone`
- `POST /v1/admin/hotels/:slug/scenarios/clone`
- `GET /v1/admin/hotels/:slug/scenarios/templates`
- `POST /v1/admin/hotels/:slug/scenarios/templates/:templateId`
- `GET /v1/admin/hotels/:slug/scenarios/export`
- `GET /v1/admin/hotels/:slug/scenarios/:id/export`
- `POST /v1/admin/hotels/:slug/scenarios/import`
- `POST /v1/admin/hotels/:slug/scenarios/import/text`

Admin UI `/scenarios` đã hỗ trợ:

- CRUD scenario.
- Bật/tắt.
- Reorder priority.
- Clone một/nhiều scenario sang khách sạn khác.
- Xem versions và rollback về snapshot cũ.
- Tạo từ template.
- Import/export YAML.
- Test scenario/routing hỗ trợ kiểm tra trigger.

## 8. Đã làm được

- Scenario chạy trong pipeline chat thật sau RAG + LLM, trừ khi dynamic facts đã trả lời trước.
- Có engine matching theo keyword, LLM intent, RAG category, always.
- Có priority, trigger mode `any/all`, giới hạn ngôn ngữ và khung giờ.
- Có action chain tuần tự.
- Có CTA URL/video/web/form service.
- Tablet hỗ trợ mở URL/video/form; nếu khách đóng CTA/modal thì không tự bật lại liên tục trong cùng ngữ cảnh.
- Có clone/import/export để tái sử dụng giữa khách sạn.
- Có versioning/rollback để quay lại cấu hình cũ khi import hoặc chỉnh nhầm.
- Có match stats `matchCount`, `lastMatchedAt`.
- Có cache scenario theo hotel 60 giây để giảm query DB.
- Có guard cho LLM intent để giảm match nhầm travel/room price/FX.
- Webhook action có thể chọn webhook từ registry nội bộ thay vì chỉ nhập URL thô.
- Routing Test Center cảnh báo khi scenario trigger trùng service/live API.
- Có Bot Quality dry-run để kiểm tra scenario cùng câu trả lời cuối mà không tạo dữ liệu thật.

## 9. Ranh giới với module khác

- Service Registry mở form dịch vụ là nguồn chính cho nghiệp vụ nhận yêu cầu khách.
- Scenario chỉ nên mở service form khi khách đã match rõ kịch bản hoặc khi CTA là một bước tự nhiên.
- Restaurant API/food-order là nguồn chính cho menu/món/order, không nên để scenario trả menu bằng text cứng.
- Live API là nguồn chính cho weather/time/date/FX.
- RAG là nguồn chính cho tri thức ổn định.
- Internal RAG/Playbook/Wiki là nguồn nội bộ cho staff, không trộn với scenario guest.

## 10. Khuyến nghị cấu hình

- Ưu tiên keyword cụm từ dài, rõ nghĩa.
- Tránh trigger một từ quá rộng.
- Nếu dùng `always`, đặt priority thấp và cân nhắc `stopOnMatch`.
- Nếu scenario chỉ để append CTA, không nên dùng `replace_response`.
- Nếu câu trả lời cần dữ liệu sống, dùng Live API hoặc mini-app rồi để scenario chỉ thêm CTA.
- CTA nên có label ít nhất `vi` hoặc `en`; nếu có tablet đa ngôn ngữ thì bổ sung `zh`, `ja`, `ko`.
- Với scenario đa ngôn ngữ, template nên có bản theo từng ngôn ngữ quan trọng.
- Sau khi chỉnh scenario, chạy `/routing-tests` để kiểm tra trigger và `/bot-quality` để kiểm tra câu trả lời cuối.

## 11. Hướng mở rộng nên làm sau

- Thêm scenario run log rút gọn để debug production mà không làm nặng conversation.
- Tự tạo test case Bot Quality từ scenario bị sửa hoặc từ conversation có survey thấp.
