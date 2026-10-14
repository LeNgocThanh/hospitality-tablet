# STT Offline & Cloud Fallback

## Mục tiêu
- Voice input phải chạy tốt khi không có Redis và không phụ thuộc DB admin.
- Ưu tiên STT offline để giảm chi phí và giữ độ ổn định.
- Có fallback cloud khi offline lỗi hoặc cần độ chính xác cao hơn.

## Hiện trạng
- STT offline đang dùng `WhisperProvider` qua service nội bộ.
- `hospitality-tablet` gửi audio lên backend, backend transcribe rồi lưu transcript vào `meta.userText`.
- Voice message vẫn hiển thị là tin nhắn thoại, nhưng có kèm text đã STT.

## Cấu hình
- `STT_MODE=offline`: chỉ dùng STT offline.
- `STT_MODE=cloud`: dùng STT cloud nếu có API key.
- `STT_MODE=fallback`: ưu tiên offline, lỗi thì fallback cloud.
- `STT_CLOUD_PROVIDER=gemini`: dùng Google AI Studio / Gemini cho STT cloud.
- `STT_CLOUD_API_KEY=...`: API key của cloud STT.
- `STT_CLOUD_MODEL=gemini-2.0-flash`: model cloud mặc định.

## Luồng xử lý
1. Tablet ghi âm và upload audio.
2. Backend gọi STT provider được cấu hình.
3. Kết quả transcript được normalize nhẹ bằng LLM nếu cần.
4. Transcript được:
   - lưu vào `request.text`
   - đưa vào `analytics.logConversation()`
   - trả về cho client qua `response.meta.userText`
5. UI cập nhật message voice thành `🎤 <transcript>`.

## Khi nào nên dùng cloud
- STT offline bị lỗi hoặc quá chậm.
- Audio có nhiễu lớn, giọng khó nhận dạng, hoặc ngôn ngữ lẫn nhiều.
- Cần tăng độ chính xác trong các tình huống quan trọng.

## Ghi chú
- `bge-m3` không liên quan đến STT; nó vẫn là embed model cho RAG/scenario.
- Nếu sau này cần thêm provider khác, nên tách theo interface `ISttProvider`.
