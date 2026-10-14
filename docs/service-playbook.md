# Service Playbook

Service Playbook là addon không bắt buộc cho từng dịch vụ khách sạn.

Mục tiêu: đưa cẩm nang xử lý ngắn gọn vào đúng nơi nhân viên làm việc, không thay thế RAG nội bộ.

## Nguyên tắc

- Dịch vụ có thể có hoặc không có playbook.
- Playbook lưu trong `ServiceRegistry.metadata.playbook`.
- Admin cấu hình bằng form key/value, textarea và checklist; không bắt admin nhập JSON.
- Staff chỉ xem hướng dẫn, checklist và mẫu note; MVP chưa bắt buộc tick checklist.
- Internal RAG đã tách riêng với Playbook: Playbook là hướng dẫn có cấu trúc theo service, Internal RAG là kho tài liệu dài/rộng hơn.

## Cấu trúc dữ liệu

```json
{
  "summary": "Mô tả ngắn quy trình xử lý.",
  "checklist": [
    { "key": "confirm_room", "label": "Xác nhận số phòng" }
  ],
  "warnings": [
    "Không vào phòng nếu khách treo biển không làm phiền."
  ],
  "completionNoteTemplate": "Đã hoàn tất lúc ... bởi ..."
}
```

## UI hiện có

- `/hotels/[slug]`: cấu hình Playbook xử lý trong từng service.
- `/service-submissions`: hiển thị playbook dưới yêu cầu dịch vụ nếu service có cấu hình.
- `/internal-wiki`: hiển thị Playbook như một phần của Wiki nội bộ, có filter theo khách sạn, bộ phận và dịch vụ.
- `hospitality-staff`: hiển thị playbook trong card công việc của nhân viên.
- `hospitality-staff` màn `Sổ tay`: tra cứu Internal RAG dùng chung, tách khỏi màn xử lý việc để nhân viên không bị ngợp.

## Seed mẫu

`scripts/seed-services.ts` có playbook mẫu cho:

- Dọn phòng / Housekeeping
- Đưa đón sân bay
- Báo lỗi / Bảo trì phòng

Chạy lại seed service sẽ cập nhật metadata theo template hiện tại của script.
