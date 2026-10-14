# STT Provider Selection

## Mục tiêu
- Tách rõ lựa chọn giữa STT offline và STT cloud.
- Giữ cấu hình đơn giản nhưng đủ linh hoạt để mở rộng sau này.

## Cấu hình chính
- `STT_MODE=offline`: chỉ dùng STT nội bộ.
- `STT_MODE=cloud`: chỉ dùng STT cloud.
- `STT_MODE=fallback`: ưu tiên offline, lỗi thì chuyển sang cloud.
- `STT_CLOUD_PROVIDER=gemini`: dùng Google AI Studio / Gemini cho STT cloud.
- `STT_CLOUD_API_KEY=...`: key để gọi cloud STT.
- `STT_CLOUD_MODEL=gemini-2.0-flash`: model cloud mặc định.

## Luật chọn provider
1. Nếu `STT_MODE=cloud` và có API key hợp lệ, dùng cloud.
2. Nếu `STT_MODE=fallback`, thử offline trước, lỗi thì cloud.
3. Nếu cloud không có key hoặc không khả dụng, quay về offline.
4. Nếu không cấu hình gì thêm, mặc định dùng offline.

## Gợi ý vận hành
- Dùng offline làm mặc định để tối ưu chi phí.
- Bật fallback cloud khi muốn tăng độ chính xác cho một số hotel.
- Sau này có thể thêm provider khác mà không cần đổi API client của tablet.
