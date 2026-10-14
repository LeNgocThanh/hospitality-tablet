# Voice Bot Infrastructure

Docker stack cho hospitality voice chatbot.

## Services

| Service | Port | Mode |
|---|---|---|
| NestJS Gateway | 3000 | prod only |
| faster-whisper | 9000 | dev + prod |
| piper-tts | 5500 | dev + prod |
| Redis | 6379 | dev + prod |
| Ollama | 11434 | external (ai-stack) |
| Qdrant | 6333 | external (ai-stack) |

---

## Dev mode (code trên máy local, services chạy Docker)

```bash
# 1. Start services (STT + TTS + Redis)
make up

# 2. Kết nối Ollama + Qdrant vào cùng network
make connect-ollama
make connect-qdrant

# 3. Chạy NestJS từ máy local
cd ../hospitality-voice-bot
pnpm start:dev
```

---

## Production mode (toàn bộ chạy Docker)

### Bước 1 — Chuẩn bị

```bash
# Copy .env.prod và điền thông tin thực
cp .env.prod .env.prod.local
# Sửa: REDIS_PASSWORD, LLM_CLOUD_API_KEY, TTS_CLOUD_API_KEY nếu cần
```

### Bước 2 — Build gateway image

```bash
# Đảm bảo hospitality-voice-bot/ nằm cùng cấp với voice-bot-infra/
ls ../hospitality-voice-bot/package.json  # phải tồn tại

make prod-build
```

### Bước 3 — Start full stack

```bash
make network
make connect-ollama   # kết nối Ollama vào voice-bot-net
make connect-qdrant   # kết nối Qdrant vào voice-bot-net
make prod-up
```

### Bước 4 — Ingest data (lần đầu)

```bash
cd ../hospitality-voice-bot

# Sửa .env trỏ đến IP/service names đúng
# Chạy ingest từ máy local (chỉ cần 1 lần)
pnpm ingest
```

### Bước 5 — Kiểm tra

```bash
make test-gateway-health
make test-chat
```

---

## Commands thường dùng

```bash
make prod-logs            # xem log toàn stack
make prod-logs-gateway    # xem log gateway
make prod-restart-gateway # restart gateway (sau khi deploy code mới)
make prod-ps              # status các containers
make gpu                  # monitor VRAM real-time
```

---

## Deploy code mới

```bash
cd voice-bot-infra
make prod-build           # rebuild gateway image
make prod-restart-gateway # restart với image mới
```

---

## Cấu trúc thư mục

```
voice-bot-infra/
├── docker-compose.yml       ← dev: STT + TTS + Redis
├── docker-compose.prod.yml  ← prod: + gateway
├── .env.prod                ← production env template
├── Makefile
├── gateway/
│   └── Dockerfile           ← multi-stage build cho NestJS
└── piper/
    ├── Dockerfile
    ├── server.py
    └── download_voices.py
```
