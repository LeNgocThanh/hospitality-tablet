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
- fallback sang nguồn khác theo thứ tự.
- có no-data message thân thiện/đa ngôn ngữ.
- truyền hotel context như lat/lng, timezone, city, hotel config.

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

Ví dụ weather:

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
