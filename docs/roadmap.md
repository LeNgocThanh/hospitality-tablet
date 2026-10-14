# Product Roadmap

Roadmap này chỉ ghi các hướng chưa hoàn tất. Những phần đã làm xong phải chuyển sang `current-capabilities-and-roadmap.md` hoặc doc module tương ứng.

## Ưu tiên gần

### 1. Smart assignment và handover nâng cao

Mục tiêu: giúp quản lý giao việc đúng người hơn, không chỉ xem workload.

- Gợi ý người nhận việc theo department, availability, workload và lịch offwork.
- Cảnh báo người sắp offwork còn việc đang mở.
- Chuyển nhiều việc cùng lúc sang người khác hoặc trả về department pool.
- Ghi note bàn giao và audit đầy đủ.
- Không tự handover chỉ vì staff đặt trạng thái `busy`.

### 2. Ops dashboard realtime sâu hơn

Supervisor View đã có nền. Phần tiếp theo là dashboard cấp khách sạn/chuỗi.

- Service/order đang chờ theo thời gian thực.
- Thiết bị/tablet đang hoạt động hoặc mất kết nối.
- Survey xấu và lifecycle cần recovery.
- Notification lỗi hoặc chưa đọc lâu.
- RAG/routing warning từ Wiki Quality và Routing Tests.
- Drill-down nhanh sang trang xử lý cụ thể.

### 3. Notification channel ngoài app

Notification in-app đã có. Phần tiếp theo là kênh ngoài app theo profile cá nhân.

- Telegram cá nhân hoặc theo nhóm.
- Zalo/Facebook nếu có tích hợp phù hợp.
- Email/SMS nếu cần cho ca quản lý.
- Escalation theo user, department, role, hotel và rule SLA.
- Log delivery theo từng channel.

### 4. Mini-app adapter mới

Mục tiêu: mở rộng ngoài food-order nhưng vẫn dùng chung catalog/inbox/activity.

Ứng viên:

- Spa booking.
- Tour booking.
- Maintenance request.
- Transport booking.
- Housekeeping checklist.

Mỗi app mới nên có:

- Mini App Catalog.
- Status domain.
- SLA nếu cần.
- Adapter Guest Activity Feed.
- Adapter Guest Inbox/Staff Inbox nếu cần xử lý vận hành.

## Ưu tiên sau

### 5. Billing/invoice nâng cao

- Hóa đơn tổng theo phòng.
- Gộp food-order/service có phí.
- Export cuối ngày.
- Tích hợp PMS/CRM.
- Template in hóa đơn theo khách sạn.

### 6. Voice ordering nâng cao

- Bot hiểu món/số lượng/options từ voice.
- Bot xác nhận lại giỏ.
- Bot mở food-order đúng context hoặc submit order nếu đủ dữ liệu.
- Luôn có bước xác nhận trước khi đặt thật.

### 7. Analytics chuyển đổi

- Hỏi → mở CTA/form/app.
- Mở form/app → submit.
- Submit → hoàn tất.
- Hoàn tất → survey.
- Survey thấp → tạo đề xuất cải thiện RAG/service/scenario.

### 8. Security production nâng cao

- MFA nếu triển khai production nghiêm túc.
- Lockout/rate limit đăng nhập.
- Password policy theo khách sạn/platform.
- Invite/reset password an toàn.
- Audit thay đổi quyền/role/membership chi tiết hơn.

## Tạm tránh

- Không hardcode service/status/department/mini-app mới ở frontend.
- Không biến report hiện tại thành KPI chính thức khi khách sạn chưa xác nhận quy trình nhân sự.
- Không tạo app riêng cho nghiệp vụ chỉ cần Service Registry form động.
- Không dùng RAG cho dữ liệu đã có API sống nếu chưa có fallback rõ ràng.
