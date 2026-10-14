# Maintenance App / Báo lỗi & Bảo trì

Maintenance App là mini-app dành cho sự cố/phát sinh kỹ thuật, không phải service form thông thường và cũng không phải order có thanh toán.

Mini-app `hospitality-maintenance` đã bám Mini App Protocol: đọc launch context chuẩn, ưu tiên `miniAppToken`, gửi `postMessage` chuẩn và map về activity feed.

## Nguyên lý

- Khách hoặc nhân viên tạo `maintenance_ticket` khi có lỗi phòng, thiết bị hoặc khu vực chung.
- Ticket có mức độ ưu tiên, vị trí, phòng/khu vực, mô tả, ảnh/video upload lên Cloudinary và lịch sử trạng thái.
- Mức độ không chỉ dùng để tô màu UI mà còn quyết định SLA mặc định và mức ưu tiên notification.
- Bộ phận chính mặc định là `maintenance`, lễ tân có thể nhìn/điều phối nếu được gán quyền.
- Khách có thể hủy ticket khi trạng thái còn `submitted`.
- Staff nhận việc bằng cách chuyển ticket sang `accepted`; hệ thống lưu người xử lý hiện tại.

## Quy trình trạng thái

Trạng thái maintenance được lưu trong `status_catalogs` với `domain = maintenance_ticket`, không chỉ hardcode ở FE.

Mỗi trạng thái có:

- `value`: mã trạng thái backend dùng.
- `label`: nhãn đa ngôn ngữ.
- `priority`: thứ tự hiển thị.
- `metadata.stage`: giai đoạn nghiệp vụ.
- `metadata.allowedTo`: danh sách trạng thái kế tiếp hợp lệ.

FE `/maintenance` lấy status catalog từ DB và chỉ hiển thị các trạng thái kế tiếp hợp lệ theo `allowedTo`. Backend cũng validate transition để tránh API gửi sai luồng, ví dụ `approved` phải đi sau `approval_required`.

```txt
submitted
→ triaged
→ inspection_started / inspecting
→ inspected
→ approval_required?
→ approved / rejected
→ accepted
→ repair_started / fixing
→ waiting_parts | external_vendor_required | on_hold
→ repaired / resolved
→ verification_required
→ verified
→ completed
```

Trạng thái kết thúc:

- `completed`: đã hoàn tất.
- `cancelled`: đã hủy.
- `duplicate`: ticket trùng với ticket khác.

Ý nghĩa khác service thường:

- `triaged`: đã phân loại lỗi/mức độ/phòng/khu vực.
- `inspection_started`, `inspecting`, `inspected`: kỹ thuật kiểm tra nguyên nhân.
- `approval_required`, `approved`, `rejected`: luồng duyệt chi phí/vật tư/công.
- `repair_started`, `fixing`, `repaired`: luồng sửa chữa.
- `waiting_parts`: chờ vật tư, nhà cung cấp hoặc quyền vào phòng.
- `external_vendor_required`: cần nhà cung cấp ngoài.
- `cannot_access_room`: chưa thể vào phòng/khu vực để xử lý.
- `resolved`: đã sửa xong nhưng còn cần nghiệm thu/xác nhận.
- `verification_required`: cần nghiệm thu.
- `verified`: đã nghiệm thu, sẵn sàng đóng.

## Work order và timeline

Maintenance không chỉ đổi status mà cần lưu worklog theo từng giai đoạn. Mỗi event trong `maintenance_ticket_events` có thể lưu:

- `stage`: `triage`, `inspection`, `approval`, `repair`, `parts`, `verification`, `completion`, `general`.
- `note`: ghi chú thao tác.
- `attachments`: ảnh/video/chứng từ của đúng giai đoạn.
- `materials`: vật tư sử dụng hoặc đề xuất sử dụng.
- `laborItems`: công sửa chữa hoặc chi phí nhân công.
- `cost`: tổng chi phí hoặc breakdown chi phí.
- `approval`: trạng thái/ghi chú/người duyệt chi phí.
- `checklist`: checklist đã tick theo playbook hoặc quy trình nội bộ.

Trên `maintenance_tickets` có snapshot/tổng hợp:

- `materials`, `laborItems`, `costSummary`, `checklistState`.
- `approvalStatus`.
- Các mốc thời gian như `responseDueAt`, `completionDueAt`, `respondedAt`, `inspectedAt`, `repairStartedAt`, `repairedAt`, `verifiedAt`.

## SLA theo mức độ

SLA mặc định theo mức độ được cấu hình tại `/hotels/[slug]` tab `Cài đặt` → `SLA bảo trì theo mức độ`, lưu trong:

```txt
hotel.settings.maintenance.slaBySeverity
```

Mặc định:

- `low`: phản hồi sau 120 phút, hoàn thành sau 72 giờ.
- `medium`: phản hồi sau 30 phút, hoàn thành sau 24 giờ.
- `high`: phản hồi sau 15 phút, hoàn thành sau 8 giờ.
- `urgent`: phản hồi sau 5 phút, hoàn thành sau 2 giờ.

Khi tạo ticket mới:

- Backend tự điền `responseDueAt` theo `createdAt + responseMinutes`.
- Backend tự điền `completionDueAt` theo `createdAt + completionHours`.
- Policy dùng tại thời điểm tạo được snapshot vào `metadata.duePolicySnapshot`.
- Nếu admin cấu hình giá trị `0`, deadline tương ứng sẽ không tự tạo.

Khi staff/admin chuyển ticket khỏi trạng thái `submitted`, backend tự set `respondedAt` nếu chưa có.

Cron notification mỗi phút kiểm tra:

- `maintenance.response.overdue`: ticket chưa có `respondedAt` và đã quá `responseDueAt`.
- `maintenance.completion.overdue`: ticket chưa kết thúc và đã quá `completionDueAt`.

Các escalation được ghi vào `maintenance_ticket_events` để tránh gửi lặp liên tục.

Notification theo mức độ:

- Tạo ticket `urgent` gửi ưu tiên khẩn cấp cho bộ phận maintenance và cấp khách sạn.
- Tạo ticket `high` gửi ưu tiên cao cho bộ phận maintenance.
- Quá hạn phản hồi/hoàn thành gửi ưu tiên khẩn cấp.
- Có thể override bằng `notification_rules` theo `eventType`, `departmentKey`, `status`, `severity`.

Chi phí/vật tư/công:

- Khi worklog có `materials` hoặc `laborItems`, backend tự tạo `expense_records`.
- Chi phí nhỏ dưới ngưỡng policy được tự duyệt và vẫn nằm trong sổ chi phí.
- Chi phí vượt ngưỡng hoặc được đánh dấu cần duyệt sẽ tạo `expense_approval_requests`.
- Cron notification sẽ tạo `maintenance.expense.approval_required` cho các approval pending từ maintenance, fallback tới bộ phận `accounting` và cấp khách sạn nếu chưa có rule riêng.
- Quản lý duyệt/từ chối ở `/expense-approvals`; kết quả được ghi ngược về timeline maintenance.
- Ngưỡng duyệt nằm trong `hotel.settings.expenseApprovalPolicy` và chỉnh ở `/hotels/[slug]` tab `Cài đặt`.

Nguyên tắc lưu ảnh/chứng từ:

- Ảnh khách gửi ban đầu lưu ở `maintenance_tickets.attachments`.
- Ảnh trước sửa, trong lúc sửa, vật tư, hóa đơn, ảnh sau sửa, nghiệm thu lưu theo từng `maintenance_ticket_events.attachments`.
- Media upload qua Cloudinary folder riêng `CLOUDINARY_MAINTENANCE_FOLDER`.

## Google Sheets sync

Maintenance có thể đồng bộ ticket và worklog timeline sang Google Sheets theo từng khách sạn.

Cấu hình nằm ở `/hotels/[slug]` tab `Cài đặt` → `Google Sheets cho Maintenance`, lưu trong:

```txt
hotel.settings.maintenance.googleSheets
```

Các trường cấu hình:

- `enabled`: bật/tắt đồng bộ Google Sheets.
- `spreadsheetId`: ID file Google Sheet.
- `serviceAccountEmail`: email service account của Google Cloud.
- `privateKey`: private key của service account, có thể nhập dạng nhiều dòng hoặc dạng có `\n`.
- `ticketsSheetName`: tên tab lưu snapshot ticket, mặc định `Maintenance Tickets`.
- `timelineSheetName`: tên tab lưu từng event/worklog, mặc định `Maintenance Timeline`.

Cách dùng:

1. Tạo service account trên Google Cloud.
2. Bật Google Sheets API cho project đó.
3. Tạo private key JSON và lấy `client_email`, `private_key`.
4. Share file Google Sheet cho `client_email` với quyền Editor.
5. Bật cấu hình trong hotel settings.

Nguyên tắc hoạt động:

- Mỗi lần tạo ticket, đổi trạng thái, gán việc hoặc thêm worklog, backend append một dòng vào tab timeline.
- Backend cũng append một dòng snapshot ticket vào tab ticket để staff dễ lọc nhanh theo trạng thái mới nhất.
- Nếu Google Sheets lỗi hoặc chưa cấu hình đủ, maintenance vẫn hoạt động bình thường; backend chỉ ghi log cảnh báo.
- Google Sheets là kênh theo dõi/phụ trợ, database vẫn là nguồn dữ liệu chuẩn.

## Backend

Module mới:

- `hospitality-voice-bot/libs/maintenance`

Bảng dữ liệu:

- `maintenance_categories`: danh mục lỗi/bảo trì theo khách sạn.
- `maintenance_tickets`: ticket bảo trì.
- `maintenance_ticket_events`: timeline/audit của ticket.

SQL cập nhật work order:

- `docs/maintenance-work-order.sql`
- `docs/expense-approvals.sql`
- `docs/maintenance-sla-deadlines.sql`

API guest/API key:

- `GET /v1/maintenance/catalog`
- `POST /v1/maintenance/media/upload`
- `POST /v1/maintenance/media/delete`
- `POST /v1/maintenance/tickets`
- `GET /v1/maintenance/tickets/:id`
- `PATCH /v1/maintenance/tickets/:id/cancel`

Các API guest của maintenance không dùng login user. Khi mở từ tablet, mini-app ưu tiên gọi API bằng `Authorization: Bearer <miniAppToken>` nếu host cấp token ngắn hạn. Nếu chưa có token, app fallback `X-API-Key` để backend biết ticket thuộc khách sạn/tablet nào.

Launch context mini-app đọc từ query:

- `apiUrl`
- `apiKey` hoặc `xApiKey`
- `hotelId`
- `sessionId`
- `lang`
- `roomNumber`
- `tableCode`
- `source`
- `sourceTabletLabel`
- `miniAppToken`, `miniAppTokenType`, `miniAppTokenExpiresIn`

Cloudinary env:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `CLOUDINARY_MAINTENANCE_FOLDER`

Nếu không có `CLOUDINARY_MAINTENANCE_FOLDER`, backend fallback về `CLOUDINARY_FOLDER`, sau đó là `hospitality/maintenance`.

API admin/JWT:

- `GET /v1/admin/hotels/:slug/maintenance/categories`
- `POST /v1/admin/hotels/:slug/maintenance/categories`
- `PUT /v1/admin/hotels/:slug/maintenance/categories/:id`
- `DELETE /v1/admin/hotels/:slug/maintenance/categories/:id`
- `GET /v1/admin/hotels/:slug/maintenance/tickets`
- `POST /v1/admin/hotels/:slug/maintenance/tickets`
- `GET /v1/admin/hotels/:slug/maintenance/tickets/:id`
- `PATCH /v1/admin/hotels/:slug/maintenance/tickets/:id/status`
- `PATCH /v1/admin/hotels/:slug/maintenance/tickets/:id/assignment`
- `POST /v1/admin/hotels/:slug/maintenance/media/upload`
- `POST /v1/admin/hotels/:slug/maintenance/media/delete`
- `GET /v1/admin/hotels/:slug/maintenance/reports/summary`

API staff:

- `PATCH /v1/staff/me/maintenance-tickets/:id/status`
- `PATCH /v1/staff/me/maintenance-tickets/:id/worklog`
- `PATCH /v1/staff/maintenance-tickets/:id/status`
- `PATCH /v1/staff/maintenance-tickets/:id/worklog`

## Mini App Catalog

Catalog mặc định:

- `appKey`: `maintenance`
- `url`: `http://localhost:5177`
- `launchMode`: `iframe`
- `statusDomain`: `maintenance_ticket`
- `departmentKeys`: `maintenance`, `frontdesk`
- `triggerKeywords`: `báo lỗi`, `sửa phòng`, `bảo trì`, `hỏng`, `maintenance`, `fix room`, `room issue`

Quyền:

- Guest/tablet: `miniapp:maintenance:create`, `miniapp:maintenance:read`
- Staff: `miniapp:maintenance:read`, `miniapp:maintenance:status:update`
- Admin: `miniapp:maintenance:manage`

## Frontend

Mini-app `hospitality-maintenance` dành cho khách/tablet/QR/public device:

- `hospitality-maintenance`
- Chạy local port `5177`.
- Dùng `@hospitality/ui`.
- Tối ưu iframe tablet: form một cột, lịch sử tách tab.
- Ưu tiên `miniAppToken` khi gọi API; chỉ fallback API key khi token không có.

Tính năng hiện có:

- Chọn loại lỗi từ catalog.
- Chọn mức độ: nhẹ, bình thường, cần xử lý sớm, khẩn cấp.
- Chọn vị trí: phòng, khu vực chung, nhà hàng, khu nội bộ, khác.
- Gửi mô tả lỗi và upload ảnh/video nếu có.
- Lưu lịch sử ticket ở `localStorage` theo `sessionId`.
- Refresh trạng thái ticket.
- Hủy ticket khi còn `submitted`.
- Gửi `postMessage` về tablet khi tạo/hủy để refresh activity feed.

Event gửi về host:

- `miniapp.ready`: app đã sẵn sàng.
- `maintenance_ticket.submitted`: khách gửi ticket bảo trì.
- `maintenance_ticket.cancelled`: khách hủy ticket khi còn `submitted`.
- `miniapp.error`: lỗi tải catalog, gửi/hủy ticket hoặc upload/xóa media.

Payload event luôn kèm context cơ bản như `hotelId`, `lang`, `source`, `sourceTabletLabel`, `roomNumber`, `tableCode` và dữ liệu ticket/media liên quan.

Nguyên tắc phân vai:

- Mini-app maintenance chỉ phục vụ báo lỗi và theo dõi trạng thái phía khách.
- Không đưa duyệt chi phí, worklog nội bộ hoặc đổi trạng thái sâu vào mini-app guest.
- Vòng xử lý nội bộ nằm ở `hospitality-staff` và admin `/maintenance`.

## Staff/Supervisor/Reports

- Staff Inbox trả thêm item type `maintenance_ticket`.
- Staff app đóng vai trò maintenance workbench cho nhân viên: nhận việc, xem mức độ, SLA phản hồi/hoàn thành, ảnh lỗi ban đầu, đổi trạng thái và ghi worklog theo giai đoạn.
- Worklog staff hỗ trợ ghi note, stage, vật tư đơn giản, chi phí vật tư/công và đánh dấu `Báo cần duyệt chi phí`.
- Khi staff báo cần duyệt chi phí, backend tạo expense approval theo policy khách sạn và notification cho kế toán/quản lý.
- Staff app có `Việc của tôi`, `Chưa nhận`, `Quá hạn`, `Sắp hạn`, `Lịch sử việc của tôi`; maintenance ticket cũng đi theo các bộ lọc này.
- Admin `/maintenance` có thể tạo phiếu báo lỗi kèm ảnh ban đầu và upload ảnh/chứng từ cho từng worklog.
- Admin `/maintenance` hiển thị SLA ngay trong danh sách ticket và chi tiết ticket: hạn phản hồi, hạn hoàn thành, trạng thái còn hạn/quá hạn/đã phản hồi/đã kết thúc.
- Danh sách ticket trong `/maintenance` hiển thị chi phí phát sinh và cảnh báo chi phí chưa duyệt.
- Worklog/Timeline hiển thị ảnh lỗi/chứng từ dạng thumbnail medium, có thể mở modal xem full ảnh/video dạng slide.
- Báo cáo maintenance hiển thị thêm tổng chi phí, chi phí chờ duyệt, đã ghi nhận, bị từ chối, số ticket quá hạn phản hồi/quá hạn hoàn thành, chi phí theo nhóm và top ticket theo chi phí.
- Supervisor workload tính cả maintenance ticket đang gán cho nhân viên.
- `/operations-reports` tính maintenance như mini-app `miniapp:maintenance`.
- Activity feed tablet trả thêm `maintenance_ticket` để khách thấy yêu cầu đã báo.
- `/expense-approvals` tổng hợp và duyệt chi phí phát sinh từ worklog maintenance.

## Việc nên làm tiếp

- Trang admin `/maintenance` đầy đủ tương tự `/laundry`: categories, tickets, reports.
- Seed danh mục lỗi phổ biến theo từng khách sạn.
- Notification rule chi tiết hơn theo từng severity/bộ phận/user nếu vận hành thực tế cần.
- UI duyệt chi phí/vật tư cho quản lý và bộ phận tài chính.
- Policy duyệt chi phí theo khách sạn/bộ phận/ngưỡng tiền.
- Mapping maintenance category với Playbook/Internal RAG để gợi ý lỗi tương tự.
- Checklist nghiệm thu/ảnh sau sửa trước khi `completed`.
