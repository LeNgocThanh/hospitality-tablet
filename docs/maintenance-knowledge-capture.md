# Maintenance Knowledge Capture

Tài liệu này quy hoạch cách biến ticket bảo trì đã xử lý xong thành tri thức nội bộ có thể tái sử dụng: case mẫu, tip, checklist, playbook hoặc Internal RAG.

## 1. Mục tiêu

Maintenance không chỉ là xử lý sự cố từng ticket. Sau một thời gian vận hành, hệ thống cần giúp khách sạn giữ lại kinh nghiệm sửa chữa:

- Lỗi đã gặp.
- Nguyên nhân thực tế.
- Cách kiểm tra.
- Cách sửa.
- Vật tư/công cụ thường dùng.
- Lưu ý an toàn.
- Checklist nghiệm thu.
- Điều kiện áp dụng cho lần sau.

Tri thức này giúp nhân viên mới xử lý nhanh hơn, giảm phụ thuộc vào kinh nghiệm cá nhân và tạo nền cho Internal RAG/Staff Copilot.

## 2. Nguyên tắc

- Không tự động nạp ticket vào RAG ngay sau khi hoàn tất.
- Ticket hoàn tất chỉ tạo `draft knowledge case`.
- Người có quyền phải review, chỉnh sửa và duyệt trước khi publish.
- Case phải loại bỏ thông tin riêng tư không cần thiết của khách.
- Case nên gắn với category/location/asset nếu dữ liệu có đủ; nếu chưa đủ thì vẫn cho lưu theo category và mô tả chung.
- Internal RAG là một target publish, không phải nơi lưu draft chính.
- Playbook/checklist là tri thức có cấu trúc; Internal RAG là tri thức tìm kiếm/tóm tắt.

## 3. Nguồn dữ liệu

Một ticket maintenance đã xử lý có thể cung cấp:

- `maintenance_tickets.categoryId`
- `maintenance_tickets.title`
- `maintenance_tickets.description`
- `maintenance_tickets.severity`
- `maintenance_tickets.locationType`
- `maintenance_tickets.roomNumber`
- `maintenance_tickets.area`
- `maintenance_tickets.assetCode`
- `maintenance_tickets.materials`
- `maintenance_tickets.laborItems`
- `maintenance_tickets.costSummary`
- `maintenance_tickets.checklistState`
- `maintenance_ticket_events.note`
- `maintenance_ticket_events.stage`
- `maintenance_ticket_events.attachments`
- `maintenance_ticket_events.materials`
- `maintenance_ticket_events.laborItems`
- `maintenance_ticket_events.checklist`

## 4. Workflow đề xuất

```txt
Ticket verified/completed
→ Admin hoặc kỹ thuật trưởng bấm "Tạo tri thức"
→ Backend tạo knowledge case ở trạng thái draft
→ Người phụ trách chỉnh sửa nội dung
→ Gửi duyệt
→ Duyệt / từ chối
→ Publish sang tip/checklist/playbook/Internal RAG
→ Lưu publication log
```

Trạng thái case:

- `draft`: mới tạo, chưa gửi duyệt.
- `reviewing`: đang chờ duyệt.
- `approved`: đã duyệt, sẵn sàng publish.
- `published`: đã publish ít nhất một target.
- `rejected`: bị từ chối.
- `archived`: lưu trữ, không dùng nữa.

## 5. Dữ liệu case

Một knowledge case nên có:

- `title`: tên case dễ hiểu.
- `problemSummary`: tóm tắt lỗi.
- `symptoms`: dấu hiệu nhận biết.
- `rootCause`: nguyên nhân hoặc giả định nguyên nhân.
- `diagnosisSteps`: các bước kiểm tra.
- `solutionSteps`: các bước sửa.
- `checklist`: checklist nghiệm thu.
- `tools`: dụng cụ cần dùng.
- `materials`: vật tư thường dùng.
- `safetyNotes`: lưu ý an toàn.
- `estimatedTimeMinutes`: thời gian xử lý ước tính.
- `costRange`: khoảng chi phí tham khảo.
- `applicability`: phạm vi áp dụng.
- `sourceSnapshot`: snapshot ticket/worklog gốc.
- `status`: trạng thái duyệt.

Ví dụ nội dung:

```txt
Tiêu đề: Xử lý bóng đèn hành lang chập chờn

Dấu hiệu:
- Đèn nhấp nháy khi bật lâu.
- Có lúc sáng yếu hoặc tắt hẳn.

Nguyên nhân thường gặp:
- Bóng lỏng chân.
- Driver LED yếu.
- Dây nguồn tiếp xúc kém.

Checklist:
1. Ngắt nguồn khu vực.
2. Kiểm tra chân bóng.
3. Đo nguồn đầu vào.
4. Thay bóng hoặc driver nếu cần.
5. Bật lại và theo dõi tối thiểu 10 phút.
```

## 6. DB đề xuất

Backend đã có entity tương ứng trong maintenance lib. Nếu môi trường không bật TypeORM synchronize, dùng SQL ghi chú:

- `docs/maintenance-knowledge-capture.sql`

### 6.1 `maintenance_knowledge_cases`

Lưu draft/case chính.

- `id`
- `hotelId`
- `sourceTicketId`
- `categoryId`
- `status`
- `title`
- `problemSummary`
- `symptoms`
- `rootCause`
- `diagnosisSteps`
- `solutionSteps`
- `checklist`
- `tools`
- `materials`
- `safetyNotes`
- `estimatedTimeMinutes`
- `costRange`
- `applicability`
- `sourceSnapshot`
- `llmGenerated`
- `createdBy`
- `reviewedBy`
- `reviewedAt`
- `publishedAt`
- `createdAt`
- `updatedAt`

`applicability` có thể chứa:

```json
{
  "hotelScope": "current",
  "departmentKeys": ["maintenance"],
  "categoryId": "uuid",
  "locationType": "room",
  "assetType": "lighting",
  "assetCode": null,
  "tags": ["electric", "lighting"]
}
```

### 6.2 `maintenance_knowledge_publications`

Lưu từng lần publish case sang target khác.

- `id`
- `caseId`
- `hotelId`
- `targetType`: tip, checklist, playbook, internal_rag
- `targetId`
- `status`
- `payloadSnapshot`
- `publishedBy`
- `publishedAt`
- `createdAt`

### 6.3 `maintenance_knowledge_feedback`

Giai đoạn sau có thể dùng để staff đánh giá case hữu ích hay không.

- `id`
- `caseId`
- `ticketId`
- `userId`
- `rating`
- `comment`
- `createdAt`

## 7. API đề xuất

### 7.1 Admin

- `POST /v1/admin/hotels/:slug/maintenance/tickets/:ticketId/knowledge-case`
- `GET /v1/admin/hotels/:slug/maintenance/knowledge-cases`
- `GET /v1/admin/hotels/:slug/maintenance/knowledge-cases/:id`
- `PUT /v1/admin/hotels/:slug/maintenance/knowledge-cases/:id`
- `PATCH /v1/admin/hotels/:slug/maintenance/knowledge-cases/:id/status`
- `POST /v1/admin/hotels/:slug/maintenance/knowledge-cases/:id/publish`
- `GET /v1/admin/hotels/:slug/maintenance/knowledge-cases/:id/publications`

Giai đoạn backend hiện tại đã áp API admin chính cho create/list/detail/update/status/publish. Publication được lưu log và payload snapshot; publish sang Internal RAG thật sẽ nối sau khi UI duyệt ổn định.

### 7.2 Staff

Giai đoạn đầu staff chỉ đọc gợi ý, chưa cần duyệt:

- `GET /v1/staff/me/maintenance-knowledge/suggestions?ticketId=...`
- `GET /v1/staff/me/maintenance-knowledge/:id`

### 7.3 Internal RAG publish

Khi publish sang Internal RAG:

- Backend tạo document/chunk trong Internal RAG collection.
- Metadata nên có:
  - `sourceType = maintenance_knowledge_case`
  - `sourceCaseId`
  - `sourceTicketId`
  - `hotelId`
  - `departmentKey = maintenance`
  - `categoryId`
  - `lang`
  - `tags`

## 8. UI đề xuất

### 8.1 Trong `/maintenance`

Ở ticket đã `verified` hoặc `completed`:

- Nút `Tạo tri thức`
- Nếu đã có case: hiển thị link `Xem knowledge case`

Tab mới:

- `Knowledge Cases`
- Filter:
  - trạng thái
  - category
  - người tạo
  - đã publish/chưa publish
  - target publish
- Mỗi case có card:
  - tiêu đề
  - nguồn ticket
  - category
  - trạng thái
  - target đã publish
  - nút sửa/duyệt/publish

### 8.2 Editor case

Form nên là field rõ ràng, không nhập JSON thô:

- Tóm tắt lỗi.
- Dấu hiệu.
- Nguyên nhân.
- Bước kiểm tra.
- Bước xử lý.
- Checklist nghiệm thu.
- Vật tư/dụng cụ.
- Lưu ý an toàn.
- Tag/phạm vi áp dụng.

### 8.3 Staff app

Giai đoạn sau:

- Khi staff mở ticket, hiển thị “Case tương tự”.
- Staff có thể mở checklist đề xuất.
- Staff có thể feedback case hữu ích/không hữu ích.

## 9. LLM hỗ trợ sinh draft

MVP có thể tạo draft bằng rule trước. Sau đó mới thêm LLM.

LLM chỉ nên sinh draft, không tự publish.

Input cho LLM:

- Ticket description.
- Worklog note.
- Materials/labor.
- Checklist đã làm.
- Ảnh/video chỉ dùng metadata hoặc mô tả, trừ khi sau này có vision model.

Output mong muốn:

- `problemSummary`
- `rootCause`
- `diagnosisSteps`
- `solutionSteps`
- `checklist`
- `safetyNotes`
- `materials`

Guardrail:

- Không đưa tên khách, số điện thoại, email vào case.
- Không khẳng định nguyên nhân nếu ticket không có đủ dữ liệu.
- Không tạo hướng dẫn nguy hiểm nếu thiếu điều kiện an toàn.
- Luôn yêu cầu người duyệt xác nhận trước publish.

## 10. Publish target

### 10.1 Tip

Tip là ghi chú ngắn:

- dùng trong staff ticket detail
- hiển thị khi category tương tự
- phù hợp với lỗi đơn giản

### 10.2 Checklist

Checklist là danh sách bước có thể tick:

- dùng cho nghiệm thu
- dùng cho worklog giai đoạn repair/verification

### 10.3 Playbook

Playbook phù hợp khi case trở thành quy trình chuẩn cho một service/category.

### 10.4 Internal RAG

Internal RAG phù hợp để staff hỏi tự nhiên:

```txt
Lỗi đèn hành lang chập chờn xử lý thế nào?
```

RAG nên nhận nội dung đã duyệt, không nhận raw ticket.

## 11. Quyền đề xuất

- `maintenance_knowledge:read`
- `maintenance_knowledge:create`
- `maintenance_knowledge:update`
- `maintenance_knowledge:review`
- `maintenance_knowledge:publish`
- `maintenance_knowledge:archive`

Gợi ý:

- Staff kỹ thuật có thể `read`.
- Trưởng bộ phận kỹ thuật có thể `create/update/review`.
- Admin/manager có thể `publish/archive`.

## 12. MVP đề xuất

Làm nhỏ trước:

1. Thêm DB `maintenance_knowledge_cases`.
2. Ticket completed có nút tạo draft.
3. Draft được tạo bằng rule từ ticket/worklog.
4. Admin sửa case.
5. Admin publish sang Internal RAG.
6. Lưu publication log.

Chưa cần làm ngay:

- LLM draft.
- Case tương tự realtime.
- Feedback hữu ích.
- Location/asset catalog nâng cao.

## 13. Mở rộng sau

- Gợi ý case tương tự theo category/location/asset.
- Báo cáo case được dùng nhiều.
- Tự đề xuất tạo case khi lỗi lặp lại nhiều lần.
- Chuẩn hóa location/category/asset catalog để insight chính xác hơn.
- Staff Copilot trả lời từ Internal RAG + approved knowledge cases.
