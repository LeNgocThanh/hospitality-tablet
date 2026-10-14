# Admin Insight Bot

Admin Insight Bot biến dashboard tĩnh thành trợ lý phân tích vận hành bằng văn bản hoặc giọng nói.

## Mục tiêu

- Cho quản lý hỏi nhanh dữ liệu vận hành thay vì tự đọc nhiều bảng.
- Tổng hợp service, mini-app, SLA, user, department và module reports.
- Đưa ra kết luận và gợi ý hành động dựa trên dữ liệu thật.
- Không để LLM tự truy vấn database trực tiếp.

## Luồng MVP

```txt
Admin hỏi bằng text/voice
→ Admin UI gửi question + hotelSlug + from/to
→ Backend gom Operations Report + module reports
→ Backend compact dataset
→ LLM phân tích dataset
→ UI hiển thị câu trả lời + bằng chứng top rows
```

## API

```http
POST /v1/admin/insights/ask
```

Quyền:

```txt
analytics:read
```

Body:

- `question`: câu hỏi của admin.
- `hotelSlug`: khách sạn cần phân tích, có thể bỏ trống để dùng phạm vi được phép.
- `from`, `to`: khoảng thời gian.
- `lang`: ngôn ngữ trả lời, mặc định `vi`.

Response chính:

- `answer`: câu trả lời của LLM.
- `provider`: provider LLM đã dùng.
- `from`, `to`, `hotelSlug`: phạm vi dữ liệu.
- `evidence`: dataset compact để UI/nhân sự kiểm chứng.

## Nguồn dữ liệu hiện tại

- Operations Report: service submissions và mini-app activity.
- Restaurant report: món bán chạy, doanh thu/order nếu module có dữ liệu.
- Laundry report: order/bill/payment nếu module có dữ liệu.
- Transport report: request, báo giá, trạng thái nếu module có dữ liệu.
- Maintenance report: ticket, severity, chi phí, trạng thái nếu module có dữ liệu.

## Nguyên tắc an toàn dữ liệu

- LLM chỉ đọc `OPERATIONS_DATA_JSON` do backend tạo.
- Không bịa số liệu ngoài dataset.
- Nếu hỏi về “phàn nàn” nhưng chưa có sentiment/complaint label, bot phải nói rõ dữ liệu chưa có nhãn đó.
- Có thể dùng proxy như SLA, hủy, lỗi, quá hạn nhưng phải nói rõ đó là proxy.
- Nếu nêu nguyên nhân chưa được chứng minh, phải ghi là giả thuyết cần kiểm chứng.

## UI hiện tại

Trang:

```txt
/operations-reports
```

Có:

- Ô nhập câu hỏi.
- Nút hỏi AI.
- Nút nhập bằng giọng nói qua Web Speech API của trình duyệt.
- Gợi ý câu hỏi mẫu.
- Khung câu trả lời và bằng chứng top services/departments/users.

## Hướng mở rộng

- Thêm intent parser để tự chọn khoảng thời gian từ câu hỏi như “tuần này”, “tháng trước”.
- Thêm complaint/sentiment label từ conversation/survey để phân tích phàn nàn thật hơn.
- Thêm tool function theo domain để Bot Admin có thể gọi từng báo cáo chuyên sâu có kiểm soát.
- Lưu lịch sử câu hỏi insight để audit quyết định vận hành.
- Sinh action item hoặc notification follow-up từ kết luận của Bot Admin.
