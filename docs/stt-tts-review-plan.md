# STT/TTS – Kết quả review code và kế hoạch sửa

Trạng thái: **đã review, chưa code**. Tài liệu này ghi lại các vấn đề tìm thấy khi đọc code thực tế của `libs/stt`, `libs/tts`, phần orchestrator gọi STT/TTS, controller upload audio, `voice-bot-infra/piper` và `.env`. Kế hoạch sửa được chia theo thứ tự ưu tiên ngôn ngữ.

> Tổng hợp mọi plan, Giai đoạn 0 bảo mật chung và danh sách câu hỏi cần chốt (đánh số Q1–Q30): [review-summary-and-decisions.md](review-summary-and-decisions.md).

## Thứ tự ưu tiên ngôn ngữ

| Tầng | Ngôn ngữ | Mục tiêu |
|---|---|---|
| 1 | Tiếng Việt, English | Chạy thật, chất lượng tốt, có test |
| 2 | Tiếng Trung, tiếng Nhật | Bật sau khi tầng 1 ổn định |
| 3 | Tiếng Hàn, tiếng Pháp, tiếng Đức… | Đã có sẵn khung nhưng chưa bật |

Nguyên tắc chung: bật ngôn ngữ cho voice bằng **cấu hình**, không phải sửa code. Ngôn ngữ chưa bật thì bot vẫn trả lời bằng text, chỉ không có audio. Tuyệt đối không dùng giọng của ngôn ngữ khác để đọc.

## Các vấn đề đã tìm thấy

| # | Vấn đề | Vị trí | Mức |
|---|---|---|---|
| 1 | Tablet ghi `audio/webm;codecs=opus` nhưng upload với tên `audio.wav`; backend không truyền `file.mimetype`, nên provider luôn khai `audio/wav`. Gemini cloud/fallback dễ lỗi. | `hospitality-tablet/src/api/client.ts` `sendAudio`, `voice-chat.controller.ts` `chatAudio`, `orchestrator.service.ts` `handleVoiceChat` | Cao |
| 2 | `_normalizeTranscript` gọi `llm.chat()` với system prompt của trợ lý khách sạn, nên LLM có thể trả lời câu hỏi thay vì chỉ chuẩn hóa transcript. Mỗi lượt voice còn tốn thêm 1 lần gọi LLM. | `orchestrator.service.ts` `_normalizeTranscript` | Cao |
| 3 | Backend/.env dùng `vi_VN-vais1000-medium`, còn infra Piper (`download_voices.py`, `DEFAULT_VOICES`) dùng `vi_VN-vivos-medium`. Dựng VPS mới từ infra sẽ không có giọng Việt. | `ai.config.ts`, `voice-bot-infra/piper/*` | Cao |
| 4 | `_resolveTtsLang` dùng regex `/[à-ỹ]/`; dải ký tự này gồm cả é/ü/ç, nên tiếng Pháp/Đức bị nhận là `vi`. Piper không có giọng cho ngôn ngữ đó thì lặng lẽ đọc bằng giọng Anh thay vì báo lỗi. | `orchestrator.service.ts` `_resolveTtsLang`, `piper.provider.ts` `_resolveVoice` | Cao |
| 5 | Ngôn ngữ Whisper trả về được ép kiểu thẳng thành `SupportedLang`; `th`/`ru`… vẫn đi tiếp vào LLM/TTS/analytics. | `whisper.provider.ts` | Cao |
| 6 | Không xử lý audio im lặng/transcript rỗng hoặc câu Whisper bịa ra kiểu "Cảm ơn các bạn đã theo dõi". | `whisper.provider.ts`, orchestrator | Trung bình |
| 7 | Fallback STT không có circuit breaker: Whisper chết thì mỗi request phải chờ 30 giây timeout rồi mới sang cloud. Config `latencyMsThreshold` và `gpuUtilThreshold` không được dùng. | `fallback-stt.provider.ts`, `ai.config.ts` | Trung bình |
| 8 | Bộ lọc text cho TTS: regex emoji trong `_stripForTts` lỗi encoding; `_sanitizeForTts` có 2 nhánh giống nhau, thiếu `\p{M}` (mất dấu tiếng Việt dạng NFD), xóa `/ % +` và dấu câu CJK `。、！？`; không giới hạn độ dài text. | `orchestrator.service.ts`, `tts.service.ts` | Trung bình |
| 9 | Gemini STT: `isAvailable()` gọi model thật (tốn tiền); đoán ngôn ngữ bằng regex; SDK `@google/generative-ai` đã bị thay bằng `@google/genai`; cần kiểm tra model mặc định `gemini-2.0-flash` còn hoạt động không. | `gemini-stt.provider.ts` | Trung bình |
| 10 | Upload audio không giới hạn kích thước và không kiểm tra loại file. | `voice-chat.controller.ts` `chatAudio` | Trung bình |
| 11 | `apps/stt-service`, `tts-service`, `llm-service`, `rag-service` chỉ là boilerplate "Hello World"; STT/TTS thực tế chạy trong gateway. | `apps/*-service` | Thấp |
| 12 | Config STT và TTS không nhất quán: `tts.cloud.provider` không được dùng; TTS tự bật fallback Azure khi có key mà không theo `mode`. Piper ghi cố định sample rate 22050. | `tts.module.ts`, `piper/server.py` | Thấp |
| 13 | Comment bị lỗi encoding (mojibake). | `azure-tts.provider.ts`, `llm.service.ts`, `orchestrator.service.ts` | Thấp |

## Kế hoạch sửa

### Giai đoạn 1 – Tiếng Việt và English chạy chuẩn

Mục tiêu: luồng voice vi/en đúng, nhanh và đọc tự nhiên.

1. **Cấu hình ngôn ngữ được bật cho voice** (nền tảng cho cả 3 tầng)
   - Thêm `VOICE_ENABLED_LANGS=vi,en` (STT và TTS cùng đọc).
   - Có một hàm `normalizeLang()` dùng chung: chuẩn hóa mã ngôn ngữ (`vi-VN`, `vietnamese` → `vi`), ngôn ngữ ngoài danh sách thì trả về `null` hoặc fallback.
   - Ngôn ngữ chưa bật: bot vẫn trả lời text, không có audio, ghi log rõ ràng.
   - Piper không có giọng cho ngôn ngữ đó thì **báo lỗi**, không lặng lẽ chuyển sang giọng English (mục 4).
2. **Truyền đúng định dạng audio** (mục 1)
   - Tablet đặt tên file theo đúng loại blob (`audio.webm`) và gửi kèm `preferredLang` khi khách đã chọn ngôn ngữ UI.
   - Controller truyền `file.mimetype` xuống `SttService.transcribe()`; Whisper đặt `filename` theo mime.
   - Giới hạn kích thước upload và chỉ cho phép `audio/*` (mục 10).
3. **Ngôn ngữ STT trả về** (mục 5): đưa qua `normalizeLang()`; ngoài danh sách thì dùng `preferredLang`, nếu không có thì về `vi`.
4. **Audio im lặng và câu Whisper bịa ra** (mục 6)
   - Transcript rỗng, `no_speech_prob` cao hoặc khớp danh sách câu bịa hay gặp (vi/en) thì bỏ qua pipeline và trả câu "Xin lỗi, tôi chưa nghe rõ" theo ngôn ngữ.
   - Truyền tham số `prompt` cho Whisper với các từ vựng khách sạn vi/en (check-in, lễ tân, giặt là…) để nhận dạng chính xác hơn.
5. **Chuẩn hóa transcript an toàn** (mục 2)
   - Prompt riêng, không dùng system prompt của trợ lý.
   - Chỉ chạy khi confidence thấp hoặc khi bật bằng setting.
   - Chặn kết quả: nếu câu sau chuẩn hóa dài/khác bản gốc quá ngưỡng thì giữ bản gốc.
6. **Chọn ngôn ngữ để đọc TTS** (mục 4): viết lại `_resolveTtsLang`. Ưu tiên ngôn ngữ của câu trả lời; heuristic chỉ dùng để phân biệt vi/en, không dùng dải `à-ỹ`.
7. **Bộ lọc text cho TTS** (mục 8)
   - Gộp `_stripForTts` và `_sanitizeForTts` thành một hàm duy nhất ở `libs/tts`.
   - Chuẩn hóa NFC, giữ `\p{M}`, bỏ emoji/markdown/URL đúng cách.
   - Đọc ký hiệu theo vi/en: `%` → "phần trăm"/"percent", `/` trong ngày tháng, `VNĐ`/`đ` → "đồng".
   - Giới hạn độ dài và cắt theo câu.
8. **Đồng bộ giọng Việt** (mục 3): chọn một giọng chuẩn (cần kiểm tra giọng nào đang cài trên VPS), cập nhật `download_voices.py`, `DEFAULT_VOICES`, `ai.config.ts` và `.env.example`. Piper đọc `sample_rate` từ file `.onnx.json` (mục 12).
9. **Test**
   - Unit test cho `normalizeLang`, bộ lọc text TTS, lọc câu Whisper bịa ra, `_resolveTtsLang`.
   - Bộ câu mẫu vi/en về số tiền, giờ, ngày, số phòng để nghe thử chất lượng Piper.

### Giai đoạn 2 – Ổn định và fallback cloud (độc lập với ngôn ngữ)

1. Circuit breaker cho STT fallback, dùng `latencyMsThreshold`; bỏ `gpuUtilThreshold` nếu không dùng (mục 7).
2. Gemini STT (mục 9): chuyển sang `@google/genai`, gửi đúng mime, yêu cầu trả JSON `{lang, text}`, `isAvailable()` chỉ kiểm tra cấu hình, kiểm tra lại tên model mặc định.
3. Thống nhất config STT/TTS: `mode` = `offline | cloud | fallback` cho cả hai, dùng `tts.cloud.provider` (mục 12).
4. Đưa thời gian STT/TTS và provider đã dùng vào `meta` và analytics để theo dõi latency.

### Giai đoạn 3 – Tiếng Trung và tiếng Nhật

1. Cài giọng Piper `zh`/`ja`, thêm vào `VOICE_ENABLED_LANGS`.
2. Bộ lọc TTS giữ dấu câu CJK `。、！？`; cắt câu theo dấu câu CJK.
3. Phân biệt `ja`/`zh` khi câu chỉ có kanji: ưu tiên ngôn ngữ STT trả về hoặc ngôn ngữ của câu trả lời.
4. Thêm câu Whisper bịa ra thường gặp cho zh/ja; thêm test.

### Giai đoạn 4 – Tiếng Hàn, Pháp, Đức và các ngôn ngữ khác

1. Cài giọng tương ứng (Piper hoặc Azure fallback), bật bằng config.
2. Bộ lọc text theo từng ngôn ngữ nếu cần.

### Dọn dẹp (làm kèm bất kỳ giai đoạn nào)

- Xóa hoặc ghi rõ trạng thái các app `apps/*-service` boilerplate (mục 11).
- Sửa comment bị lỗi encoding (mục 13).
- Cập nhật `docs/stt-offline.md`, `docs/stt-provider-selection.md`, `docs/tts-language.md`, `docs/tts-multilingual-voices.md` sau khi code xong.

## Câu hỏi còn mở

Hai câu dưới đây là Q6 và Q16 trong file tổng hợp. Liên quan: Q7 (có dùng cloud fallback hay không).

- Trên VPS đang cài giọng Piper tiếng Việt nào (`vais1000` hay `vivos`)?
- Có muốn đánh giá giọng TTS tiếng Việt khác ngoài Piper nếu chất lượng chưa đạt không? (sẽ quyết định sau khi nghe thử bộ câu mẫu ở Giai đoạn 1)

## Liên quan

- [llm-orchestrator-review-plan.md](llm-orchestrator-review-plan.md): chuẩn hóa transcript dùng `LlmService.complete()`; TTS lang và lọc text nằm trong orchestrator.
- Doc tính năng đã thêm "Hạn chế đã biết": `stt-offline.md`, `stt-provider-selection.md`, `tts-language.md`, `tts-multilingual-voices.md`.
