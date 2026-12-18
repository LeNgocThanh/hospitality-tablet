# STT Provider Selection

## Mục tiêu
- Tách rõ lựa chọn giữa STT offline và STT cloud.
- Giữ cấu hình đơn giản nhưng đủ linh hoạt để mở rộng sau này.

## Cấu hình chính
- `STT_MODE=offline`: chỉ dùng STT nội bộ.
- `STT_MODE=cloud`: chỉ dùng STT cloud.
- `STT_MODE=fallback`: ưu tiên offline, lỗi thì chuyển sang cloud.
- `STT_FALLBACK_ENABLED=true`: bật fallback offline → cloud kể cả khi `STT_MODE=offline`.
- `STT_CLOUD_PROVIDER=gemini`: dùng Google AI Studio / Gemini cho STT cloud.
- `STT_CLOUD_API_KEY=...`: key để gọi cloud STT.
- `STT_CLOUD_MODEL=gemini-2.0-flash`: model cloud mặc định.

## Luật chọn provider
1. Nếu `STT_MODE=cloud` và có API key hợp lệ, dùng cloud.
2. Nếu `STT_MODE=fallback`, thử offline trước, lỗi thì cloud.
3. Nếu cloud không có key hoặc không khả dụng, quay về offline.
4. Nếu không cấu hình gì thêm, mặc định dùng offline.

Code chọn provider nằm ở `libs/stt/src/stt.module.ts`. Cloud hiện chỉ hỗ trợ `gemini`. Giá trị `STT_CLOUD_PROVIDER` khác sẽ được coi như không có cloud.

## Hạn chế đã biết (review 2026-12-18)

- Fallback chưa có circuit breaker. `STT_FALLBACK_GPU_UTIL` và `STT_FALLBACK_LATENCY_MS` chưa được dùng.
- Cấu hình STT và TTS chưa thống nhất: TTS tự bật fallback Azure khi có key mà không theo `TTS_MODE`.
- Kế hoạch sửa: [stt-tts-review-plan.md](stt-tts-review-plan.md).

## Gợi ý vận hành
- Dùng offline làm mặc định để tối ưu chi phí.
- Bật fallback cloud khi muốn tăng độ chính xác cho một số hotel.
- Sau này có thể thêm provider khác mà không cần đổi API client của tablet.
