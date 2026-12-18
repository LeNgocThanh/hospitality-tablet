# Live APIs

## Mục tiêu

Live APIs xử lý dữ liệu realtime hoặc dữ liệu không nên dựa vào trí nhớ LLM/RAG.

Ví dụ:

- thời gian/ngày tháng hiện tại.
- thời tiết hôm nay/ngày mai.
- tỷ giá.
- hotel config nội bộ.
- dữ liệu fallback khi API ngoài lỗi.

## Trang admin

Admin quản lý tại:

```txt
hospitality-admin /live-apis
```

Live API có thể:

- bật/tắt.
- cấu hình priority.
- áp dụng cho một/nhiều/toàn bộ khách sạn.
- có no-data message thân thiện/đa ngôn ngữ.
- dùng hotel context (lat/lng, timezone, city) lấy từ **hotel settings**.

Chưa chạy đúng như cấu hình (xem mục "Hạn chế đã biết" ở cuối):

- Fallback theo thứ tự: rule đầu tiên lỗi mà có `noDataMessage`/`defaultValue` thì trả luôn, không thử rule kế tiếp.
- Trường `fallbackTo` và `config` của rule được lưu nhưng orchestrator không đọc.
- Rule `kind = 'custom'` được lưu nhưng không có code chạy.

## Nguyên tắc trigger

Live API chỉ nên chạy khi intent đủ rõ.

Ví dụ:

- “Hôm nay thứ mấy?” → time/date.
- “Thời tiết ngày mai thế nào?” → weather.
- “100 USD bằng bao nhiêu VND?” → FX.

Không nên trigger time/date chỉ vì câu có chữ “time”.

Ví dụ:

- “What time is check-in?” phải ưu tiên RAG/scenario/hotel policy, không trả giờ hiện tại.

## Priority và fallback

Một nhóm live API có thể có nhiều nguồn:

1. API thật bên ngoài.
2. Hotel config nội bộ.
3. Fixed value.
4. No-data message.

Ví dụ weather (thiết kế mong muốn; hiện bước chuyển giữa các rule chưa đúng như trên):

1. gọi Open-Meteo theo lat/lng.
2. fallback theo location/city nếu lat/lng lỗi.
3. fallback về hotel config nếu có.
4. nếu không có dữ liệu thì trả message lịch sự.

## Weather

Weather ưu tiên:

- `latitude`
- `longitude`
- `timezone`
- fallback `city/location`

Admin settings nên dùng dropdown/field kiểm soát để giảm nhập sai.

Các weather code nên được map ngôn ngữ bằng i18n/config. Nếu thiếu mapping, LLM có thể rewrite sang ngôn ngữ khách đang dùng, nhưng prompt phải cấm trộn nhiều ngôn ngữ trong cùng câu trả lời.

## Time/date

Time/date nên là live API riêng để kiểm soát trigger tốt hơn, không chỉ dựa vào dữ liệu backend luôn gửi kèm.

Fallback backend chỉ nên dùng khi live API không cấu hình hoặc lỗi.

## FX

FX không nên lưu như RAG.

Hệ thống có thể dùng:

- API tỷ giá live có hỗ trợ VND.
- cấu hình FX nội bộ theo hotel.
- fixed fallback nếu khách sạn muốn dùng tỷ giá riêng.

Nếu API ngoài không có VND hoặc lỗi, không được tự đoán tỷ giá.

## No-data message

Khi không có dữ liệu:

- không nói “unavailable” lẫn tiếng Anh trong câu tiếng Việt.
- không đoán.
- dùng message thân thiện theo ngôn ngữ khách.

Ví dụ:

```json
{
  "vi": "Mình chưa có đủ dữ liệu realtime để trả lời chính xác phần này.",
  "en": "I do not have enough real-time data to answer this accurately yet."
}
```

## Hạn chế đã biết (review 2026-12-18)

Chi tiết và phương án nâng cấp nguồn dữ liệu: [live-apis-review-plan.md](live-apis-review-plan.md). Lỗi định tuyến liên quan: [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md) A2, A5–A8.

Lỗi:
- Hỏi "ngày kia" vẫn trả thời tiết ngày mai.
- Câu thời tiết tiếng Anh chứa mô tả tiếng Việt, vì weather code chỉ được map sang tiếng Việt.
- Câu FX hiện "(nguồn: registry)" thay vì tên nguồn thật. Tách số tiền kiểu Việt Nam (`1.000.000`, "500k") chưa đúng.
- API ngoài lỗi mạng có thể làm cả lượt chat trả 500.
- Regex nhận intent dùng `\b`, không khớp với chữ tiếng Việt có dấu ("tỷ giá", "giờ").

Cấu hình và quản trị:
- Lưu rule là xóa hết rồi tạo lại, không dùng transaction, và từng rule không được validate.
- Chưa có nút "chạy thử rule".
- Chưa có cache cho weather, FX và geocoding.

Nguồn dữ liệu:
- Bản miễn phí của Open-Meteo chỉ cho phi thương mại.
- open.er-api cập nhật 1 lần/ngày và bắt buộc ghi nguồn.
- Tỷ giá trả về là mid-market, không phải giá mua/bán tại quầy.
- Frankfurter (ECB) không có VND.
- Các quyết định cần chốt: Q13–Q15 trong [review-summary-and-decisions.md](review-summary-and-decisions.md).
