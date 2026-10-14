# Deployment Notes

## Local dev

Chạy từng app theo nhu cầu:

- `hospitality-voice-bot`: backend/gateway.
- `hospitality-admin`: admin dashboard.
- `hospitality-tablet`: tablet UI.
- `hospitality-food-order`: mini-app đặt món.
- Infra như Qdrant/Ollama/Piper có thể chạy bằng Docker/VPS tùy môi trường.

## Cấu hình quan trọng

- `LLM_MODE`, `LLM_OFFLINE_URL`, `LLM_MODEL`
- `EMBED_MODEL`
- `STT_MODE`, `STT_CLOUD_PROVIDER`, `STT_CLOUD_API_KEY`
- `TTS_MODE`, `TTS_OFFLINE_URL`, `TTS_VOICE_*`
- `DATABASE_URL`
- `QDRANT_URL`
- `NEXT_PUBLIC_API_URL`
- `VITE_API_URL`
- `VITE_API_KEY`
- `VITE_HOTEL_ID`
- `VITE_FOOD_ORDER_URL`
- `NEXT_PUBLIC_FOOD_ORDER_URL`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- `CLOUDINARY_RESTAURANT_FOLDER` hoặc `CLOUDINARY_FOLDER` nếu muốn đổi thư mục upload ảnh/video món.

## API key

API key cho tablet/staff/integration nên tạo từ admin theo khách sạn, không phụ thuộc danh sách hardcode trong `.env`.

Tablet thường cần scope:

- `chat:write`
- `service:submit`

Staff/integration có thể cần:

- `service:read`
- `service:status:update`

## Redis

Redis hiện là tùy chọn. Nếu không cấu hình Redis URL, các flow chính vẫn phải chạy được bằng DB/API hiện có.

## Food-order local

Dev local mặc định:

```txt
http://localhost:5175
```

Mini App Catalog `food_order.url` nên trỏ đến URL này trong dev. `route` để trống vì food-order là app riêng.
