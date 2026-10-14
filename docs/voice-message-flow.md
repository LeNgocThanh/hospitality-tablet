# Voice Message Flow

## Mục tiêu
- Voice message phải hiển thị là tin nhắn thoại.
- Đồng thời cần có transcript text để lưu DB, hiển thị admin và debug.

## Luồng tổng quát
1. Người dùng nhấn mic trên tablet.
2. Tablet ghi âm và upload audio lên backend.
3. Backend gọi STT provider đã cấu hình.
4. Transcript được normalize nhẹ nếu cần.
5. Backend lưu transcript vào request/log/meta.
6. Backend trả response gồm:
   - text bot trả lời
   - audio TTS
   - `meta.userText` là transcript voice
7. Tablet cập nhật message voice thành `🎤 <transcript>`.

## Lưu DB / admin
- Voice input phải được lưu như một conversation bình thường.
- `request.text` không được để trống nếu đã transcribe được.
- `conversation.created` webhook cũng nên mang transcript để admin đọc lại được.

## UI behavior
- Voice message ban đầu có thể hiển thị trạng thái xử lý.
- Sau khi STT xong, message đó được update thành transcript.
- Nếu STT thất bại, giữ nguyên nhãn voice và báo lỗi nhẹ.

## Lưu ý
- Không nên chỉ lưu `audioB64` mà bỏ transcript.
- Không nên để voice message chỉ hiện “Tin nhắn thoại” nếu đã có text.
- Transcript là dữ liệu quan trọng cho admin, analytics, search, và debug.
