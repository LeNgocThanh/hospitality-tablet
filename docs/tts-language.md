# TTS Language Safety

## Mục tiêu

TTS phải đọc tự nhiên theo ngôn ngữ câu trả lời và không đọc các ký tự gây khó chịu như URL, emoji, markdown hoặc dấu đặc biệt.

## Đã có

- Sanitize text trước khi synthesize.
- Làm mềm hoặc bỏ URL/email/emoji/markdown-like symbols.
- Chọn voice theo ngôn ngữ thay vì hardcode `vi-VN`.
- Piper voice mapping theo từng ngôn ngữ và fallback rõ ràng.
- Nếu thiếu voice offline cho một ngôn ngữ, backend vẫn trả text và có thể bỏ audio lượt đó thay vì làm lỗi toàn bộ chat.

## Hạn chế đã biết (review 2026-12-18)

Các mục trong "Đã có" ở trên mới chạy đúng một phần:

- Chọn ngôn ngữ đọc (`_resolveTtsLang`) dùng regex `/[à-ỹ]/`, nên câu tiếng Pháp hoặc Đức có dấu cũng bị coi là tiếng Việt.
- Bộ lọc text cho TTS:
  - regex emoji bị lỗi encoding;
  - thiếu `\p{M}`, nên chữ Việt dạng NFD bị mất dấu;
  - xóa ký tự `/ % +` và dấu câu CJK `。、！？`;
  - không giới hạn độ dài text.
- Giọng tiếng Việt lệch giữa backend (`vi_VN-vais1000-medium`) và Piper infra (`vi_VN-vivos-medium`), xem `tts-multilingual-voices.md`.
- Kế hoạch sửa (ưu tiên vi/en trước): [stt-tts-review-plan.md](stt-tts-review-plan.md).

## Quy ước

- Không trộn nhiều ngôn ngữ trong câu trả lời nếu không cần thiết.
- Nếu user dùng tiếng Anh, không chọn voice tiếng Thái/Việt để đọc.
- Nếu text chứa link/CTA, TTS chỉ nên đọc phần thân thiện, không đọc nguyên URL dài.
- Emoji và ký tự markdown không nên đi vào audio.

## Liên quan

- `docs/tts-multilingual-voices.md`
- `docs/stt-offline.md`
- `docs/voice-message-flow.md`
