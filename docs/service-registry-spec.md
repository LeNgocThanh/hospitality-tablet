# Service Registry Spec

## Mục tiêu

Service Registry cho phép khai báo dịch vụ theo dữ liệu thay vì hardcode màn hình riêng cho từng dịch vụ.

Hệ thống cần:

- bot mở form động theo service đã cấu hình.
- admin tạo/sửa dịch vụ mà không cần thêm field DB mới.
- mỗi khách sạn override dịch vụ từ catalog gốc.
- lưu submission, audit, SLA và notification.
- mở rộng được sang mini-app hoặc API nội bộ sau này.

## Khái niệm

- **Service Catalog**: danh mục dịch vụ gốc toàn hệ thống, quản lý tại `/catalogs`.
- **Service Registry**: dịch vụ đã áp vào một khách sạn, quản lý tại `/hotels/[slug]`.
- **Form schema**: mô tả field form động khách sẽ điền.
- **Trigger**: từ/cụm từ giúp bot nhận ra khách muốn dùng dịch vụ.
- **CTA**: nút hành động hiển thị cho khách.
- **Submission**: dữ liệu khách gửi qua form.
- **Audit event**: lịch sử đổi trạng thái hoặc thao tác với submission.

## Cấu hình service

Mỗi service nên có:

- `catalogKey`
- `serviceKey`
- `statusWorkflowKey`
- `name`, `description`
- `enabled`
- `priority`
- `triggers`
- `cta`
- `formSchema`
- `endpoint`
- `fallbackText`
- `metadata`

## Cấu hình field

Mỗi field trong `formSchema` nên có:

- `key`
- `role`
- `label`
- `type`
- `required`
- `placeholder`
- `options`
- `validation`
- `order`
- `helpText`

Role nên dùng khi có thể:

- `guest_name`
- `room_number`
- `time_service`
- `guest_note`

## Luồng vận hành

1. Khách chat/voice hoặc bấm quick service.
2. Matcher kiểm tra service intent rõ ràng.
3. Nếu match rõ, bot/tablet mở form dịch vụ.
4. Nếu không rõ, hệ thống fallback qua scenario, live API, RAG, LLM.
5. Khách submit form.
6. Backend lưu `ServiceSubmission`.
7. Backend ghi `service_submission_events`.
8. Backend gửi Telegram nếu bật.
9. Tablet hiển thị activity trong `Yêu cầu của bạn`.
10. Admin xử lý tại `/service-submissions` và xem timeline tại `/service-audit`.

## Nguyên tắc mở rộng

- Dịch vụ đơn giản dùng form động.
- Nghiệp vụ nhiều màn hình như đặt món nên dùng mini-app.
- Không thêm cột DB cho mỗi field dịch vụ mới.
- Không xóa payload lịch sử khi form schema thay đổi.
- Không hardcode status/filter nếu đã có catalog DB.
