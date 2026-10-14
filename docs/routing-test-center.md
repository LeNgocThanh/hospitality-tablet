# Routing Test Center

## Mục tiêu

`/routing-tests` giúp admin phát hiện cấu hình trigger dễ gây bot chạy sai nhánh, sau đó test câu hỏi mẫu để thấy route dự kiến.

Trang này không thay thế chat thật. Nó là công cụ kiểm tra cấu hình trước khi vận hành.

Nếu cần kiểm tra chất lượng câu trả lời thực tế sau khi sửa RAG/scenario/live API/prompt, dùng `/bot-quality`. Routing Test Center chỉ soi route/trigger dự kiến, còn Bot Quality chạy dry-run end-to-end và lưu kết quả test case.

## Cảnh báo cấu hình

Analyzer hiện kiểm tra:

- Trigger trùng giữa `service` và `scenario`.
- Trigger trùng giữa `mini_app` và `service`/`scenario`.
- Trigger quá rộng như `giá`, `ngày`, `service`, `menu`.
- Scenario có trigger `always`.
- Scenario dùng `llm_intent`, cần test thêm vì STT/câu dài có thể làm sai intent.

## Dry-run câu hỏi

Admin nhập câu hỏi, chọn khách sạn và ngôn ngữ.

Backend trả về:

- `winner`: route dự kiến thắng.
- `candidates`: các route có thể match.
- `conflicts`: cảnh báo runtime, ví dụ service và scenario cùng match.
- `reason`: lý do match.

Dry-run đọc `hotel.settings.routingPriorities` để sắp xếp candidate theo đúng cấu hình của khách sạn.

Thứ tự preview hiện tại:

1. `dynamic/live API`: thời tiết, thời gian, tỷ giá, menu nhà hàng.
2. `mini_app`: app nhỏ theo `triggerKeywords` và `routingPriority`.
3. `service`: service form candidate theo trigger dịch vụ.
4. `scenario`: kịch bản theo keyword/always/intent preview.
5. `RAG / LLM fallback`.

## Giới hạn hiện tại

- Dry-run không gọi LLM classifier thật.
- Dry-run không gọi RAG search thật.
- Dry-run không ghi conversation/lifecycle.
- `llm_intent` chỉ được preview theo heuristic keyword để cảnh báo rủi ro.

## Hướng mở rộng

- Tạo test trực tiếp từ conversation lỗi.
- Gọi RAG dry-run để biết `rag_category` có match thật hay không.
