# RAG – Kết quả review code và kế hoạch sửa

Trạng thái: **đã review, chưa code**. Phạm vi gồm `libs/rag` (`rag.service.ts`, ingestion, chunker, parser), các endpoint `rag/*` và `internal-rag/*` trong `voice-chat.controller.ts`, và chỗ orchestrator gọi RAG. Ưu tiên ngôn ngữ: Việt và English trước.

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt (đánh số Q1–Q30): [review-summary-and-decisions.md](review-summary-and-decisions.md).

Ký hiệu: ✅ = đã chạy thử để xác nhận.

## A. Chất lượng truy xuất – ảnh hưởng trực tiếp câu trả lời cho khách

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | **Lọc cứng theo ngôn ngữ**: chỉ lấy chunk có `lang = ngôn ngữ của câu hỏi` hoặc `all`. Khách sạn nạp tài liệu tiếng Việt thì khách hỏi bằng English không nhận được chunk nào, và ngược lại. `bge-m3` là model đa ngôn ngữ, tìm chéo ngôn ngữ tốt, nhưng bộ lọc này chặn mất. Kết hợp với lỗi ngôn ngữ text chat luôn là `vi` (plan orchestrator A4) thì kết quả càng lệch. | `rag.service.ts` `search` dòng 52–71 | Rất cao |
| A2 | Không có chunk nào thì system prompt không có câu "không được bịa thông tin khách sạn". Câu hỏi như giá phòng hay giờ mở hồ bơi mà không có tài liệu thì LLM tự bịa. | `llm.service.ts` `_buildSystemPrompt` | Rất cao |
| A3 | ✅ Overlap cắt ngang giữa chữ (`prev.slice(-150)`), nên chunk bắt đầu bằng mảnh vụn như "n của khách sạn…". Overlap còn bị cộng 2 lần với các đoạn đã qua sliding window, khiến chunk vượt `maxChunkSize`. | `text-chunker.ts` `_applyOverlap` | Cao |
| A4 | Chunk không mang tiêu đề hoặc heading của tài liệu. Một chunk như "Mở cửa 6:00–22:00" không cho biết đang nói về hồ bơi hay nhà hàng, nên tìm kiếm và trả lời đều sai. Chunker không tách theo heading markdown. | `text-chunker.ts`, `ingestion.service.ts` | Cao |
| A5 | ✅ Tài liệu ngắn hơn 50 ký tự (ví dụ "Wifi: Hotel123 / pass: abc123") sinh **0 chunk**, không báo lỗi; admin tưởng đã nạp xong. | `text-chunker.ts` `minChunkSize` | Cao |
| A6 | Query đưa vào RAG là nguyên câu khách vừa nói. Câu nối tiếp như "còn giá thì sao?" không có ngữ cảnh nên tìm sai. | orchestrator gọi `rag.search(userText…)` | Trung bình |
| A7 | `scoreThreshold = 0.6` và `topK = 4` cố định cho mọi khách sạn, chưa hiệu chỉnh theo `bge-m3` và theo dữ liệu thật. | `ai.config.ts` | Trung bình |
| A8 | Chỉ có tìm kiếm vector. Tên riêng, mã phòng, con số (giá, giờ) dễ bị trượt; chưa có keyword/hybrid search. | `rag.service.ts` | Thấp (cân nhắc sau) |
| A9 | `_itemToNaturalText` ghi cứng nhãn tiếng Việt "Giá:", "Thành phần:" bất kể ngôn ngữ của tài liệu. | `ingestion.service.ts` | Thấp |

## B. Bảo mật và phân quyền

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| B1 | **Đường dẫn file tạm lấy thẳng `file.originalname`** (`path.join(os.tmpdir(), originalname)`). Tên file kiểu `../../...` có thể ghi file ra ngoài thư mục tmp. Hai lần upload trùng tên chạy cùng lúc sẽ ghi đè lên nhau. Upload cũng không giới hạn kích thước hay loại file. | `voice-chat.controller.ts` `ingestFile`, `internal-rag/ingest/file` | Rất cao |
| B2 | Các endpoint thao tác theo `documentId` (`GET/PUT/DELETE rag/document/:id`, `clone`, phần internal tương ứng) **không kiểm tra tài liệu thuộc khách sạn nào**. Admin khách sạn A có thể đọc, sửa, xóa hoặc clone tài liệu của khách sạn B. Riêng `PUT` với `hotelId = A` sẽ xóa tài liệu của B rồi tạo lại dưới A. | controller + `rag.service.ts` | Rất cao |
| B3 | `PermissionGuard.extractHotelIds` chỉ đọc `hotelIds` và `targetHotelIds` khi là **mảng**. Upload multipart gửi chuỗi (`hotelIds=hotelB`) thì guard bỏ qua, nhưng `_resolveTargetHotelIds` vẫn chấp nhận, nên có thể nạp dữ liệu vào khách sạn ngoài phạm vi. | `permission.guard.ts`, controller | Rất cao |
| B4 | `GET rag/documents` và `rag/quality` khi không truyền `hotelId` trả về dữ liệu của **mọi khách sạn**. Tài liệu "unassigned"/seed hiển thị cho mọi admin. | controller, `listDocuments` | Cao |

## C. Hiệu năng và độ bền

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| C1 | `updateDocument` xóa tài liệu cũ **trước** rồi mới embed và nạp lại. Ollama lỗi giữa chừng thì tài liệu mất hẳn. | `rag.service.ts` | Cao |
| C2 | Nạp tài liệu embed **từng chunk một** qua `/api/embeddings`. Endpoint này đã bị thay bằng `/api/embed`, hỗ trợ embed theo lô. Upload một file cho N khách sạn thì parse và embed lại N lần song song (`Promise.all`), dồn tải lên Ollama. | `_embed`, `ingestDocument`, controller | Cao |
| C3 | Search của Internal RAG lấy `topK × 5` rồi mới lọc hotel/department trong bộ nhớ. Khi nhiều khách sạn, 20 ứng viên có thể đều thuộc khách sạn khác và kết quả rỗng. Bộ lọc phải đặt trong query Qdrant. | `search` dòng 50, 75 | Cao |
| C4 | Chưa tạo payload index (`hotel_id`, `lang`, `document_id`, `hotel_scope`, `department`), nên Qdrant phải quét toàn bộ khi lọc. Chậm dần khi dữ liệu tăng. | `_ensureCollection` | Trung bình |
| C5 | `_ensureCollection` gọi Qdrant ở **mọi** lần search. Kích thước vector ghi cứng 1024; đổi embed model sẽ hỏng âm thầm. | `rag.service.ts` | Trung bình |
| C6 | `listDocuments` và `qualityReport` scroll **toàn bộ collection** của mọi khách sạn rồi mới lọc trong bộ nhớ. | `rag.service.ts` | Trung bình |
| C7 | `cloneDocument` làm mất metadata (hotelScope, department, serviceKey, tags) và embed lại toàn bộ thay vì copy vector có sẵn. | `rag.service.ts` | Trung bình |
| C8 | Health check chỉ gọi `/api/tags`, không kiểm tra embed model đã được pull hay chưa. Vận hành: LLM và embed model cùng chạy trên Ollama, nên cần `keep_alive` hoặc `OLLAMA_MAX_LOADED_MODELS` để tránh nạp lại model mỗi lượt (mất vài giây). | `healthCheck`, infra | Trung bình |
| C9 | `internal-rag/answer` gọi `llm.chat()` kèm system prompt của trợ lý khách. Cùng loại lỗi với B5 trong plan orchestrator. | controller | Thấp |
| C10 | Có code chết (`_addOverlap`); chỉ có test cho chunker; `apps/rag-service` là boilerplate. | | Thấp |

## Kế hoạch sửa

### Giai đoạn 0 – Bảo mật (làm đầu tiên)

1. B1: file tạm dùng tên ngẫu nhiên (`crypto.randomUUID()` + đuôi file đã kiểm tra), hoặc parse thẳng từ buffer không cần ghi đĩa. Giới hạn kích thước và chỉ cho phép `.pdf/.docx/.txt/.md/.json`.
2. B3: `extractHotelIds` đọc được cả chuỗi và chuỗi phân tách dấu phẩy, dùng cùng logic với `_resolveTargetHotelIds`.
3. B2: mọi endpoint theo `documentId` đọc `hotel_id` của tài liệu trước, kiểm tra quyền với khách sạn đó, rồi mới thao tác. `deleteDocument`/`updateDocument` luôn lọc thêm theo `hotel_id`.
4. B4: `hotelId` bắt buộc với người không có `platform:manage`; chỉ platform mới xem "tất cả".

### Giai đoạn 1 – Chất lượng trả lời cho tiếng Việt và English

1. A1: bỏ lọc cứng theo ngôn ngữ ở guest search, chỉ lọc theo khách sạn. Nếu cần ưu tiên chunk cùng ngôn ngữ thì cộng điểm khi sắp xếp, không loại bỏ. Câu trả lời vẫn theo ngôn ngữ của khách (LLM tự dịch nội dung chunk).
2. A2: khi không có chunk, thêm vào system prompt: "Không có dữ liệu khách sạn cho câu này. Không đoán giá, giờ, chính sách; hướng khách hỏi lễ tân hoặc đề nghị chuyển nhân viên." Câu cần thống nhất với plan orchestrator B6.
3. A3, A4, A5: viết lại chunker:
   - tách theo heading markdown, rồi đoạn, rồi câu;
   - overlap theo ranh giới câu hoặc từ, không cộng dồn, không vượt kích thước tối đa;
   - mỗi chunk lưu `title` và `section` trong payload, phần text đem embed có thêm tiền tố "Tiêu đề › Mục";
   - tài liệu ngắn vẫn tạo 1 chunk; nếu 0 chunk thì trả lỗi rõ ràng cho admin.
4. A6: câu khách ngắn hoặc có đại từ ("còn…", "cái đó", "what about…") thì ghép thêm lượt hỏi trước của khách vào query. Không tốn thêm lần gọi LLM.
5. A7: thêm **bộ đánh giá truy xuất** dùng lại test set của Bot Quality: mỗi câu hỏi gắn tài liệu đúng, đo hit@k cho vi/en, từ đó chọn `scoreThreshold`/`topK`. Cho phép ghi đè theo khách sạn trong `hotel.settings.rag`.
6. Chạy lại chunk và embed cho tài liệu hiện có sau khi đổi chunker (script migrate, chạy theo từng khách sạn).

### Giai đoạn 2 – Hiệu năng và độ bền

1. C2: chuyển sang `/api/embed` theo lô (ví dụ 16–32 chunk một lần); nạp file cho nhiều khách sạn thì parse và embed **một lần** rồi ghi cho từng khách sạn.
2. C1: embed xong toàn bộ trước, sau đó mới xóa bản cũ và ghi bản mới. Có thể dùng version trong payload để chuyển đổi an toàn.
3. C3: đưa bộ lọc hotel/department của Internal RAG vào filter Qdrant (`should`: `hotel_scope=all` hoặc `hotel_id=X`; tương tự cho department).
4. C4, C5: tạo payload index khi khởi động; chỉ kiểm tra collection một lần và cache lại; lấy kích thước vector từ embed model.
5. C6: `listDocuments` và `qualityReport` lọc theo `hotel_id` ngay trong Qdrant.
6. C7: clone copy vector và metadata thay vì embed lại.
7. C8: health check kiểm tra embed model đã được pull; ghi chú cấu hình Ollama (`keep_alive`, số model nạp cùng lúc) vào `deployment-notes.md`.

### Giai đoạn 3 – Mở rộng (cân nhắc sau)

- A8: hybrid search (vector + keyword hoặc sparse) cho tên riêng và con số.
- A9: nhãn khi nạp JSON có cấu trúc theo ngôn ngữ tài liệu.
- Xuất FAQ/RAG ra JSON-LD (đã nằm trong roadmap).

### Dọn dẹp

C9, C10: dùng hàm LLM riêng cho tác vụ nội bộ (theo plan orchestrator), xóa code chết, thêm test cho `search` (bộ lọc), chunker mới và kiểm tra quyền theo `documentId`.

## Liên quan

- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): A4 (ngôn ngữ text chat), B5 (prompt nội bộ), B6 (fallback khi không trả lời được), C1 (dry-run dùng chung pipeline, cần cho bộ đánh giá truy xuất).
- [stt-tts-review-plan.md](stt-tts-review-plan.md)
