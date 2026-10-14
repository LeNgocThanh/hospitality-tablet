# Bot Quality Test Sets

`/bot-quality` là trang kiểm thử chất lượng bot tách riêng khỏi `/conversations`, `/guest-inbox` và `/guest-journeys`.

Mục tiêu:

- Chạy lại từng câu hỏi bằng dry-run.
- Không ghi conversation thật.
- Không trigger service/order/webhook/notification thật.
- Giúp admin kiểm tra bot sau khi sửa RAG, scenario, live API hoặc prompt.

## Cách chạy

MVP hiện tại chạy theo từng test case:

- `Run current`: chạy câu hiện tại.
- `Run & Next`: chạy câu hiện tại rồi chuyển sang câu tiếp theo.
- `Next`: chuyển case, chưa chạy.
- `Auto run`: chạy lần lượt từ case hiện tại, concurrency bằng 1.
- `Stop`: dừng sau request hiện tại, không bắn thêm câu mới.

## Dữ liệu lưu

Test cases lưu trong bảng `bot_quality_test_cases`.
SQL tham khảo cho production nằm ở `docs/bot-quality-test-cases.sql`.

Mỗi case có:

- `hotelId`
- `question`
- `lang`
- `expectedSource`
- `expectedKeywords`
- `lastStatus`
- `lastResult`
- `lastRunAt`

Kết quả chạy lưu ngay vào `lastResult` của case để MVP nhẹ, chưa cần queue hoặc bảng run history riêng.

## Check tự động MVP

Backend chấm các check cơ bản:

- Có chứa keyword kỳ vọng không.
- Có match source kỳ vọng không nếu cấu hình.
- Có lẫn placeholder/unavailable không.
- Với tiếng Việt, bắt một số lỗi mix tiếng Anh phổ biến.

Sau này có thể thêm LLM-as-judge và history nhiều lần chạy.
