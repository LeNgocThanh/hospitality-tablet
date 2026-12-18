# Scenario – Kết quả review code và kế hoạch sửa

Trạng thái: **đã review, chưa code**. Phạm vi gồm `libs/scenario` (service, matcher, executor, templates, entity), `apps/gateway/src/admin/scenario.controller.ts` và chỗ orchestrator gọi `scenarios.run()`. Ưu tiên ngôn ngữ: Việt và English trước.

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt (đánh số Q1–Q30): [review-summary-and-decisions.md](review-summary-and-decisions.md).

Ký hiệu: ✅ = đã chạy thử để xác nhận.

## A. An toàn và đúng nghĩa – ảnh hưởng trực tiếp tới khách

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| A1 | ✅ **Keyword so khớp theo chuỗi con sau khi bỏ dấu**, không theo ranh giới từ. Kết quả thực tế:<br>• kịch bản khẩn cấp có `cháy` → `chay`, nên "Nhà hàng có **món chay** không?" hiện thông báo **KHẨN CẤP**;<br>• `help` khớp "Can you **help** me book a taxi?", cũng ra KHẨN CẤP;<br>• template nhà hàng có `ăn` → `an`, khớp gần như mọi câu ("b**an**", "c**an**", "th**an**h to**án**");<br>• `món` → `mon`, khớp "Monday". | `scenario-matcher.ts` `_matchKeyword`, `_normalize` | Rất cao |
| A2 | **Kịch bản khẩn cấp chạy sau cùng**: sau RAG, sau LLM chính, và chỉ ở `ai_full`. Nếu LLM chậm hoặc lỗi thì không bao giờ có phản hồi khẩn cấp. Ở `human_full`/`hybrid_forms_auto`, "cháy!" chỉ nhận câu "đã chuyển cho nhân viên". Khẩn cấp cũng chỉ trả text, **không tạo notification hay handoff** cho nhân viên. | orchestrator `handleVoiceChat`, executor | Rất cao |
| A3 | Template khẩn cấp có số điện thoại giả (`028-3822-xxxx`, `tel:02838220000`). Tạo từ template mà không sửa thì khách thấy số sai. Template ghi "113/115" trong khi trigger có "cháy/fire"; số cứu hỏa ở Việt Nam là **114**. | `SCENARIO_TEMPLATES` `tpl-emergency` | Cao |
| A4 | `triggerMode = 'all'` mà danh sách trigger rỗng thì `[].every()` = `true`, nên kịch bản khớp **mọi câu**. | `_checkTriggers` | Trung bình |
| A5 | `timeRange` qua đêm (22:00–06:00) không bao giờ khớp. | `_checkTimeRange` | Thấp |
| A6 | Keyword tiếng Trung/Nhật/Hàn bị `_normalize` xóa sạch (chỉ giữ a-z0-9 và 4 ký tự `旅行観光`), nên trigger zh/ja/ko không hoạt động. Thuộc giai đoạn ngôn ngữ sau. | `_normalize` | Thấp (hiện tại) |

## B. Bảo mật

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| B1 | **IDOR**: guard chỉ kiểm tra `:slug`, còn `:id` của kịch bản không được đối chiếu với `slug`. Admin khách sạn A gọi `/hotels/A/scenarios/<id của B>` thì sửa, xóa, bật/tắt, rollback, xem version được kịch bản của B. Clone thì kéo được kịch bản của B về A. `reorder` cũng cập nhật priority theo `id` bất kỳ. | `scenario.controller.ts`, `scenario.service.ts` (`findOne(id)` không lọc hotel) | Rất cao |
| B2 | Action `webhook_call` cho nhập **URL tự do**:<br>• gửi toàn bộ `ctx` (câu khách, sessionId, ragChunks, câu trả lời) ra URL bất kỳ;<br>• có thể trỏ vào địa chỉ nội bộ (SSRF);<br>• dữ liệu trả về được merge thẳng vào `variables`, rồi chèn vào câu trả lời và URL của CTA mà không kiểm tra. | `scenario-executor.ts` `_webhookCall` | Cao |
| B3 | `_interpolate` chèn `{{user_text}}` và biến từ webhook vào URL của CTA mà không encode. | `_appendCta`, `_interpolate` | Trung bình |

## C. Hiệu năng và tính nhất quán với pipeline

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| C1 | Scenario chạy **sau** LLM chính. Action `llm_generate` gọi LLM **thêm một lần nữa** rồi thay câu trả lời, nên lượt LLM chính bị bỏ phí. Template `tpl-default` (`always` + `rag_search` + `llm_generate`) làm **mọi tin nhắn** tốn gấp đôi RAG và LLM. | orchestrator, executor | Cao |
| C2 | ✅ `_enforceSingleLanguage` coi câu trả lời là "lẫn tiếng Anh" khi có từ ASCII từ 4 chữ trở lên **và** có ký tự ngoài ASCII. Câu tiếng Việt nào cũng thỏa (ví dụ "trong", "khách"), nên mọi `llm_generate` tiếng Việt tốn thêm 1 lần LLM để viết lại. | executor | Cao |
| C3 | Matcher và executor **tự tạo OpenAI client** gọi thẳng Ollama, bỏ qua `LlmService`: không timeout (mặc định 10 phút + 2 lần retry), không fallback cloud. `llm_intent` thêm 1 lần gọi LLM cho mỗi tin nhắn khi có kịch bản dùng loại trigger này. | matcher, executor | Cao |
| C4 | `rag_search` của scenario tự gọi Qdrant bằng axios (không timeout), embed lại câu đã embed ở RAG chính, dùng ngưỡng riêng 0.5 và endpoint `/api/embeddings` cũ. Logic khác hẳn `RagService`. | executor `_ragSearch` | Trung bình |
| C5 | `llm_generate` không có history, hotel system prompt, hay context khách/phòng, nên câu trả lời từ scenario "khác giọng" với bot chính và không biết ngữ cảnh hội thoại. | executor | Trung bình |
| C6 | `routingPriorities.scenario` (mặc định 3, trên `live_api` = 4) không được tôn trọng thật: scenario chỉ chạy sau dynamic facts/live API và sau LLM. Cấu hình hiện tại chỉ quyết định scenario có chạy sau RAG hay không. | orchestrator | Trung bình |
| C7 | Cập nhật thống kê dùng `() => 'match_count + 1'`, trong khi cột không dùng snake naming (tên cột là `matchCount`), nên rất có thể SQL lỗi và bị `.catch(() => {})` nuốt. `matchCount`/`lastMatchedAt` không bao giờ tăng. Cần kiểm tra trên DB. | `scenario.service.ts` `run` | Trung bình |
| C8 | Cache 60 giây chỉ nằm trong từng process; chạy nhiều instance thì sửa kịch bản xong instance khác chưa thấy. `clone`/`toggle`/`reorder` không lưu version; `versionNo` có thể trùng khi lưu đồng thời. | service | Thấp |
| C9 | Comment bị lỗi encoding (mojibake) trong executor. | executor | Thấp |

## Kế hoạch sửa

### Giai đoạn 0 – An toàn và bảo mật (làm đầu tiên)

1. **A1 – So khớp keyword theo từ**: chuẩn hóa cả câu và keyword (bỏ dấu, lowercase), sau đó so theo **ranh giới token**, không so chuỗi con. Keyword nhiều từ thì so theo cụm token liên tiếp. Thêm tùy chọn `exact` (giữ dấu) cho các từ mà bỏ dấu sẽ đổi nghĩa ("cháy" ≠ "chay"). Đây là bộ so khớp dùng chung với router của orchestrator (plan orchestrator, Giai đoạn 1 mục 2).
2. **A2 – Khẩn cấp thành lớp riêng, chạy đầu tiên**:
   - Phát hiện khẩn cấp **trước** mọi thứ (trước botMode, live API, RAG, LLM), chỉ dùng rule, không phụ thuộc LLM.
   - Chạy ở **mọi** `botOperationMode`.
   - Luôn tạo notification ưu tiên cao và `handoffRequired` cho lễ tân/an ninh.
   - Danh sách từ khẩn cấp vi/en được kiểm soát chặt; bỏ "help" đơn lẻ, dùng cụm như "help me", "call ambulance", "cứu tôi"…
3. **A3**: template khẩn cấp lấy số điện thoại từ `hotel.settings` (lễ tân), sửa số cứu hỏa thành 114. Người nhận, kênh và số điện thoại sẽ quyết định sau (Q4). Tạm thời gửi cho `frontdesk` qua rule notification, thiết kế để cấu hình được. Không cho bật kịch bản khẩn cấp khi số lễ tân còn trống hoặc còn placeholder.
4. **B1**: mọi thao tác theo `:id` kiểm tra `scenario.hotelId === slug`. Clone kiểm tra cả nguồn và đích; `reorder` chỉ cập nhật id thuộc `slug`; `versions`/`rollback` kiểm tra hotel.
5. **B2, B3**:
   - `webhook_call` chỉ dùng webhook trong registry (`webhookId`), bỏ URL tự do (hoặc chỉ cho platform admin, chặn IP nội bộ).
   - Payload gửi đi chỉ gồm các trường cần thiết.
   - Dữ liệu trả về chỉ nhận các key đã khai báo, giá trị là chuỗi ngắn.
   - Giá trị chèn vào URL phải `encodeURIComponent`.

### Giai đoạn 1 – Đúng logic cho tiếng Việt và English

1. A4: không cho lưu kịch bản không có trigger; matcher coi danh sách trigger rỗng là không khớp.
2. A5: hỗ trợ khung giờ qua đêm.
3. C2: bỏ `_enforceSingleLanguage` dạng regex. Nếu cần chống lẫn ngôn ngữ thì đặt trong system prompt (đã có) và chỉ kiểm tra lẫn khi ngôn ngữ đích là `en`.
4. C7: sửa cập nhật thống kê (`increment` của TypeORM) và kiểm tra trên DB.
5. Test: bảng câu mẫu vi/en cho matcher, bắt buộc gồm các ca dương tính giả ở A1.

### Giai đoạn 2 – Đưa scenario vào đúng chỗ trong pipeline

1. C1, C6: tách scenario thành 2 pha:
   - **Pha trước LLM** (`match`): xác định kịch bản khớp. Kịch bản thay hẳn câu trả lời (`replace_response`, `llm_generate`) thì **không gọi LLM chính**; vị trí so với live API/RAG theo đúng `routingPriorities`.
   - **Pha sau LLM** (`decorate`): chỉ `inject_template` before/after và `append_cta` trên câu trả lời đã có.
2. C3, C4, C5: matcher và executor dùng `LlmService` và `RagService`, có timeout, fallback, đúng bộ lọc hotel. `llm_generate` nhận history, hotel prompt và context giống bot chính. `rag_search` dùng lại kết quả RAG đã có nếu category phù hợp.
3. `llm_intent`: gộp vào **một** lần phân loại chung với router (plan orchestrator B2), không thêm lần gọi riêng.
4. Xem lại `tpl-default`: bỏ, hoặc đổi thành mô tả "luồng mặc định" (không cần kịch bản).

### Giai đoạn 3 – Vận hành

1. C8: lưu version cho clone/toggle/reorder; `versionNo` dùng unique constraint hoặc retry. Nếu chạy nhiều instance thì invalidate cache qua Redis pub/sub (đã có backplane).
2. Routing Test Center và Bot Quality hiển thị kịch bản nào khớp và lý do (keyword nào, intent nào).
3. C9: sửa encoding.

### Giai đoạn ngôn ngữ sau (zh/ja…)

A6: so khớp keyword CJK (không bỏ ký tự CJK; tách token theo ký tự hoặc dùng `Intl.Segmenter`).

## Liên quan

- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): bộ so khớp keyword dùng chung (A2), số lần gọi LLM (B2), pipeline/dry-run (C1).
- [rag-review-plan.md](rag-review-plan.md): `rag_search` của scenario cần dùng `RagService` đã sửa.
- `docs/scenario-flow.md`: đã thêm mục "Hạn chế đã biết" (2026-12-18). Cập nhật lại mô tả sau khi code.
- [notifications-hitl-review-plan.md](notifications-hitl-review-plan.md): khẩn cấp phải tạo notification ưu tiên cao.
- [rbac-identity-auth-review-plan.md](rbac-identity-auth-review-plan.md): IDOR theo `:id` có cùng gốc với RBAC A3.
