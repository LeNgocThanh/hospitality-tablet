# Operations Reports

Trang admin:

```txt
/operations-reports
```

Mục tiêu: báo cáo vận hành service submissions và mini-app orders theo thời gian, bộ phận, nhân sự và dịch vụ/app.

## API

```http
GET /v1/admin/operations/reports/service
```

Query params:

- `hotelSlug`: slug khách sạn, bỏ trống để xem tất cả khách sạn trong phạm vi quyền.
- `from`: ngày bắt đầu dạng `YYYY-MM-DD`; nếu chỉ gửi ngày thì hệ thống tính từ `00:00:00.000`.
- `to`: ngày kết thúc dạng `YYYY-MM-DD`; nếu chỉ gửi ngày thì hệ thống tính đến `23:59:59.999`.
- `groupBy`: `day`, `month`, `quarter`.
- `departmentKey`: lọc theo bộ phận.
- `userId`: lọc theo người xử lý hiện tại.
- `serviceId`: lọc theo dịch vụ hoặc mini-app. Giá trị service catalog dùng dạng `service:<serviceKey>`, mini-app dùng dạng `miniapp:<appKey>`.

Quyền cần có:

```txt
analytics:read
```

```http
POST /v1/admin/insights/ask
```

Body:

- `question`: câu hỏi của admin bằng văn bản hoặc nội dung đã nhận từ giọng nói.
- `hotelSlug`: slug khách sạn; bỏ trống hoặc `all` để hỏi trên phạm vi được phép.
- `from`, `to`: khoảng thời gian phân tích.
- `lang`: ngôn ngữ trả lời, mặc định `vi`.

Endpoint này tạo dataset gọn từ Operations Report và report các mini-app, sau đó đưa cho LLM phân tích. LLM không tự query database trực tiếp.

## Nguồn dữ liệu hiện có

Báo cáo hiện gộp:

- `service_submissions`.
- `food_orders` với key `miniapp:food_order`.
- `laundry_orders` với key `miniapp:laundry`.
- `transport_requests` với key `miniapp:transport`.
- `maintenance_tickets` với key `miniapp:maintenance`.

Dropdown dịch vụ trong admin lấy từ DB catalog gốc:

- `service_catalogs`.
- `mini_app_catalogs`.

Nhờ vậy khi chọn “Tất cả khách sạn”, danh sách không bị nhân bản theo từng hotel registry.

## Metric hiện có

- `total`: tổng số việc trong khoảng thời gian.
- `submitted`: yêu cầu còn ở trạng thái mới gửi.
- `assigned`: yêu cầu đã có người xử lý hiện tại hoặc bộ phận xử lý.
- `unassigned`: yêu cầu chưa có người xử lý hiện tại và chưa có bộ phận xử lý.
- `open`: yêu cầu chưa kết thúc, không tính `completed` và `cancelled`.
- `acknowledged`: yêu cầu đã nhận.
- `processing`: yêu cầu đang xử lý hoặc đã gửi đi.
- `completed`: yêu cầu hoàn tất.
- `cancelled`: yêu cầu đã hủy.
- `failed`: yêu cầu lỗi.
- `slaBreached`: số việc đã có escalation SLA hoặc mini-app đang quá hạn theo deadline có trong adapter.
- `openSlaWarning`: số việc đang mở và sắp quá hạn.
- `openSlaOverdue`: số việc đang mở và đã quá hạn.
- `completionRate`: tỷ lệ hoàn tất trên tổng yêu cầu.
- `cancelRate`: tỷ lệ hủy trên tổng yêu cầu.
- `failureRate`: tỷ lệ lỗi trên tổng yêu cầu.
- `avgFirstResponseMinutes`: thời gian phản hồi đầu tiên trung bình, tạm tính từ `assignedAt` hoặc `updatedAt` khi status không còn `submitted`.
- `avgCompletionMinutes`: thời gian kết thúc trung bình cho `completed` hoặc `cancelled`.

## SLA và thời gian xử lý

### Service submissions

Service submissions đọc SLA từ metadata của service:

- `responseDueMin`: hạn phản hồi sau khi khách gửi yêu cầu.
- `service_time`: nếu form có field role `service_time`, hệ thống dùng làm hạn phục vụ.
- `warningBeforeServiceMin`: ngưỡng cảnh báo sắp đến hạn.
- Escalation event trong `service_submission_events` vẫn được tính vào `slaBreached`.

### Mini-app

Mini-app được đưa vào report qua Mini App Adapter Contract.

- Adapter map dữ liệu riêng của từng app sang `MiniAppOperationRow`.
- `assignedAt` dùng để tính phản hồi đầu tiên nếu có.
- `responseDueAt` và `completionDueAt` dùng để tính `openSlaWarning`, `openSlaOverdue` và `slaBreached`.
- Hiện adapter đã hỗ trợ `food_order`, `laundry`, `transport` và `maintenance`.

Với mini-app chưa có deadline riêng, report vẫn tính tổng/open/completed/cancelled/user/department bình thường nhưng SLA warning/overdue có thể bằng `0`.

## Grouping

Báo cáo trả về:

- `summary`: tổng quan toàn bộ filter.
- `byPeriod`: theo ngày/tháng/quý.
- `byDepartment`: theo bộ phận xử lý.
- `byUser`: theo người xử lý hiện tại; chưa có người xử lý nằm ở nhóm `unassigned`.
- `byService`: theo dịch vụ hoặc mini-app.

## Drill-down trong admin

Trang `/operations-reports` có thể bấm từ các thẻ tổng quan hoặc từng dòng bảng để mở `/service-submissions` với filter tương ứng:

- Tổng việc, việc mở, hoàn tất, quá hạn/SLA, chưa gán.
- Sắp quá hạn, đang quá hạn, phản hồi trung bình và hoàn tất trung bình được hiển thị bằng card riêng.
- Theo thời gian, bộ phận, nhân sự hoặc dịch vụ.
- Dòng service mở sang `/service-submissions`.
- Dòng `miniapp:food_order` mở sang `/restaurant`.
- Dòng `miniapp:laundry` mở sang `/laundry`.
- Dòng `miniapp:transport` mở sang `/transport`.
- Dòng `miniapp:maintenance` mở sang `/maintenance`.
- Filter khách sạn, ngày, dịch vụ, bộ phận và user đang chọn sẽ được truyền tiếp sang trang danh sách.

Khi chọn một khách sạn cụ thể, bộ lọc nhân sự dùng dropdown theo hotel membership thay vì nhập tay `userId`.

## Bot Admin phân tích dashboard

Trang `/operations-reports` có khung Bot Admin để hỏi dashboard bằng text hoặc voice input của trình duyệt.

Ví dụ:

- “Tuần này dịch vụ nào đang quá SLA nhiều nhất?”
- “Bộ phận nào đang tải cao nhất?”
- “Món nào bán chạy nhất tuần qua?”

Nguyên tắc:

- Backend gom dữ liệu report trước, LLM chỉ đọc dataset đã cấp.
- Câu trả lời phải nêu rõ kết luận, dữ liệu chính và gợi ý hành động.
- Nếu dataset chưa có nhãn phàn nàn/sentiment, Bot Admin phải nói rõ và dùng proxy như SLA, hủy, lỗi, quá hạn.
- UI hiển thị thêm bằng chứng top service/bộ phận/user để admin kiểm tra lại.

## Người xử lý hiện tại

Hệ thống dùng `assignedUserId` như current handler/owner của yêu cầu dịch vụ.

- Nếu quản lý gán/chuyển giao cho user A, A là người xử lý hiện tại.
- Nếu chưa có ai được gán nhưng staff đăng nhập bấm nhận việc, bắt đầu xử lý hoặc hoàn tất, backend tự ghi staff đó vào `assignedUserId`.
- Nếu đã có người xử lý hiện tại, đổi trạng thái sẽ không tự đổi sang người khác; muốn đổi người cần thao tác gán/chuyển giao rõ ràng.
- Timeline vẫn lưu tất cả actor thao tác, nhưng filter/báo cáo vận hành chính đi theo người xử lý hiện tại.

## Nguyên tắc MVP

- Chưa tạo bảng aggregate riêng.
- Backend tính trực tiếp từ `service_submissions`, `service_submission_events` và dữ liệu mini-app qua adapter.
- Giới hạn truy vấn hiện tại là 10.000 submissions trong khoảng lọc.
- Khi dữ liệu thật lớn, nâng cấp sang bảng aggregate như `ops_daily_metrics`.

## Lưu ý KPI

Giai đoạn này chỉ dùng để quan sát vận hành, chưa dùng làm KPI nhân sự chính thức.

Lý do:

- Một yêu cầu có thể được nhiều người thao tác trong timeline, nhưng báo cáo chính tính theo người xử lý hiện tại/cuối cùng.
- Một số dịch vụ chưa bắt buộc có `service_time`, nên SLA phục vụ phụ thuộc cấu hình từng service.
- User/department workflow còn đang hoàn thiện.
