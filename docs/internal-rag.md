# Internal RAG cho Staff

## Mục tiêu

Internal RAG là kho tri thức nội bộ dành cho nhân viên. Nó tách biệt với Guest RAG để tránh lộ thông tin vận hành, quy trình xử lý, checklist nội bộ hoặc ghi chú nhạy cảm cho khách.

## Tách collection

Hệ thống dùng 2 Qdrant collections:

- Guest RAG: `QDRANT_COLLECTION`, mặc định `hospitality_kb`.
- Internal RAG: `QDRANT_INTERNAL_COLLECTION`, mặc định `${QDRANT_COLLECTION}_internal`.

Nếu không cấu hình `QDRANT_INTERNAL_COLLECTION`, backend tự dùng collection internal theo hậu tố `_internal`.

## Quyền

- `internal_knowledge:read`: tra cứu Internal RAG.
- `internal_knowledge:manage`: upload, sửa, xóa tài liệu Internal RAG.

Role mặc định:

- `hotel_admin`: có quyền read/manage.
- Các role staff mặc định: có quyền read.

## API chính

- `POST /v1/internal-rag/query`: staff/admin tra cứu nội bộ.
- `POST /v1/internal-rag/answer`: staff/admin hỏi đáp nội bộ, LLM tóm tắt chỉ từ chunks Internal RAG.
- `POST /v1/internal-rag/ingest`: ingest text chunks vào Internal RAG.
- `POST /v1/internal-rag/ingest/file`: upload file vào Internal RAG.
- `GET /v1/internal-rag/documents`: danh sách tài liệu nội bộ.
- `GET /v1/internal-rag/document/:documentId`: xem chi tiết tài liệu.
- `PUT /v1/internal-rag/document/:documentId`: cập nhật tài liệu.
- `DELETE /v1/internal-rag/document/:documentId`: xóa tài liệu.
- `GET /v1/internal-rag/quality`: kiểm tra chất lượng knowledge nội bộ.

## Staff app

Staff app có màn “Sổ tay” cho user có quyền `internal_knowledge:read`.

Luồng hiện tại:

1. Nhân viên chọn khách sạn.
2. Nhân viên chọn bộ phận hoặc để “Tất cả bộ phận”.
3. Nhập câu hỏi nội bộ.
4. Staff app gọi `/v1/internal-rag/answer`.
5. Backend search Internal RAG trước.
6. Nếu có chunks phù hợp, LLM tóm tắt câu trả lời chỉ dựa trên chunks đó.
7. Staff app hiển thị câu trả lời tóm tắt và danh sách nguồn tham chiếu bên dưới.

Nguyên tắc an toàn:

- Không có chunks thì không gọi LLM để đoán. Khi đó backend trả câu cố định bằng tiếng Việt (chưa theo `lang`).
- Câu trả lời giữ lại mục "Người liên quan" (người biên soạn, review, xử lý) nếu context có.
- Prompt yêu cầu LLM không thêm quy trình ngoài context.
- Nếu context chưa đủ, câu trả lời phải nói rõ chưa đủ dữ liệu nội bộ.

## Admin UI

Admin tách 2 trang RAG:

- `/knowledge`: Guest RAG, chỉ dùng cho nội dung có thể trả lời khách.
- `/internal-knowledge`: Internal RAG, dùng cho SOP/checklist/hướng dẫn nội bộ của nhân viên.
- Khi nạp Internal RAG có thể chọn phạm vi khách sạn và bộ phận bằng form, không nhập JSON.
- `/internal-wiki`: Wiki nội bộ dạng đọc/search, dùng cho admin tra cứu nhanh tài liệu Internal RAG.
- `/wiki-quality`: dashboard kiểm tra lỗi Internal RAG và độ đầy đủ của Playbook/SLA/service metadata.

Sidebar admin nhóm menu theo ngữ cảnh để tránh nhầm giữa Guest RAG, Internal RAG, kịch bản, vận hành và cấu hình.

## Wiki nội bộ

Wiki nội bộ là lớp hiển thị thân thiện trên Internal RAG:

- Không thay thế trang quản trị `/internal-knowledge`.
- Không tạo DB/wiki riêng ở giai đoạn này.
- Có filter theo khách sạn, bộ phận, dịch vụ, ngôn ngữ và nhóm tài liệu.
- Search gọi `/v1/internal-rag/query` theo filter khách sạn/bộ phận hiện tại.
- Nếu chọn tất cả khách sạn/bộ phận, hệ thống ưu tiên tài liệu scope all.
- Hiển thị thêm Playbook lấy từ `service.metadata.playbook`.
- Tài liệu và Playbook có phân trang riêng để trang không quá dài.
- Chunks dài hiển thị dạng mở/thu gọn và đổi nhãn thành “Mục” để đọc giống sổ tay.

## Metadata scope

Internal RAG hỗ trợ metadata không bắt buộc để tăng độ chính xác:

- `hotel_scope=all`: tài liệu dùng chung cho tất cả khách sạn.
- `hotel_scope=specific` + `hotel_id`: tài liệu chỉ dùng cho đúng khách sạn đó.
- `department_scope=all`: tài liệu dùng chung cho tất cả bộ phận.
- `department_scope=specific` + `department`: tài liệu chỉ trả về khi query đúng bộ phận.
- `service_key`: ghi chú dịch vụ liên quan, dùng cho lọc/mở rộng sau.

Quy tắc match:

- Nếu tài liệu có `hotel_scope=specific`, query từ khách sạn khác không được lấy.
- Nếu tài liệu có `department_scope=specific`, query không đúng bộ phận không được lấy.
- Nội dung dùng chung nên lưu một bản với scope `all`, không clone sang từng khách sạn/bộ phận.

Cách lọc hiện tại: search lấy `topK × 5` ứng viên từ Qdrant rồi mới lọc hotel/bộ phận **trong bộ nhớ**. Khi có nhiều khách sạn, kết quả có thể rỗng dù tài liệu tồn tại. Plan chuyển sang lọc bằng filter của Qdrant.

## Hạn chế đã biết (review 2026-12-18)

Chi tiết: [rag-review-plan.md](rag-review-plan.md).

Bảo mật:
- Các endpoint theo `documentId` (xem, sửa, xóa) chưa kiểm tra tài liệu thuộc khách sạn nào (IDOR).
- `documents` và `quality` không truyền `hotelId` thì trả dữ liệu mọi khách sạn.
- Upload dùng `file.originalname` làm đường dẫn file tạm (path traversal).

Lỗi chung với Guest RAG:
- Chunker cắt overlap giữa chữ. Tài liệu ngắn hơn 50 ký tự sinh 0 chunk mà không báo lỗi.
- Chunk không mang tiêu đề hoặc heading.
- `updateDocument` xóa tài liệu cũ trước rồi mới nạp lại.

Riêng `/answer`:
- Gọi `llm.chat()` kèm system prompt của trợ lý khách, không dùng prompt nội bộ riêng.
- Không truyền `hotelId` thì mặc định lấy khách sạn đầu tiên trong membership của user.

## Nguyên tắc dữ liệu

- Guest RAG chỉ chứa nội dung an toàn để trả lời khách.
- Internal RAG chứa SOP, checklist, hướng dẫn xử lý, escalation, ghi chú vận hành.
- Playbook vẫn là cấu hình gắn trực tiếp vào service, dùng cho checklist nhanh.
- Internal RAG là kho tri thức rộng hơn, không bắt buộc gắn với service cụ thể.
