# TTS Language Safety

## Mục tiêu

TTS phải đọc tự nhiên theo ngôn ngữ câu trả lời và không đọc các ký tự gây khó chịu như URL, emoji, markdown hoặc dấu đặc biệt.

## Đã có

- Sanitize text trước khi synthesize.
- Làm mềm hoặc bỏ URL/email/emoji/markdown-like symbols.
- Chọn voice theo ngôn ngữ thay vì hardcode `vi-VN`.
- Piper voice mapping theo từng ngôn ngữ và fallback rõ ràng.
- Nếu thiếu voice offline cho một ngôn ngữ, backend vẫn trả text và có thể bỏ audio lượt đó thay vì làm lỗi toàn bộ chat.

## Quy ước

- Không trộn nhiều ngôn ngữ trong câu trả lời nếu không cần thiết.
- Nếu user dùng tiếng Anh, không chọn voice tiếng Thái/Việt để đọc.
- Nếu text chứa link/CTA, TTS chỉ nên đọc phần thân thiện, không đọc nguyên URL dài.
- Emoji và ký tự markdown không nên đi vào audio.

## Liên quan

- `docs/tts-multilingual-voices.md`
- `docs/stt-offline.md`
- `docs/voice-message-flow.md`
