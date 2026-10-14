.PHONY: up down logs ps test-stt test-tts network \
        prod-up prod-down prod-logs prod-build \
        connect-ollama connect-qdrant gpu

COMPOSE      = docker compose -f docker-compose.yml
COMPOSE_PROD = docker compose -f docker-compose.prod.yml --env-file .env.prod

# ─── Dev (STT + TTS + Redis only) ──────────────────────────────────────────────
network:
	docker network create voice-bot-net 2>/dev/null || echo "network already exists"

up: network
	$(COMPOSE) up -d --build
	@echo ""
	@echo "  faster-whisper: http://localhost:9000"
	@echo "  piper-tts:      http://localhost:5500"
	@echo "  redis:          localhost:6379"

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f

logs-whisper:
	$(COMPOSE) logs -f faster-whisper

logs-piper:
	$(COMPOSE) logs -f piper-tts

ps:
	$(COMPOSE) ps

# ─── Production (full stack với gateway) ───────────────────────────────────────
prod-build:
	$(COMPOSE_PROD) build gateway

prod-up: network
	$(COMPOSE_PROD) up -d
	@echo ""
	@echo "  gateway:        http://localhost:3000"
	@echo "  health:         http://localhost:3000/v1/health"
	@echo "  faster-whisper: http://localhost:9000"
	@echo "  piper-tts:      http://localhost:5500"
	@echo "  redis:          localhost:6379"

prod-down:
	$(COMPOSE_PROD) down

prod-logs:
	$(COMPOSE_PROD) logs -f

prod-logs-gateway:
	$(COMPOSE_PROD) logs -f gateway

prod-restart-gateway:
	$(COMPOSE_PROD) restart gateway

prod-ps:
	$(COMPOSE_PROD) ps

# ─── Test endpoints ────────────────────────────────────────────────────────────
test-stt:
	@echo "Test faster-whisper health..."
	curl -s http://localhost:9000/health | python3 -m json.tool

test-tts-health:
	@echo "Test piper-tts health..."
	curl -s http://localhost:5500/health | python3 -m json.tool

test-tts-vi:
	@echo "Test TTS tiếng Việt..."
	curl -s -X POST http://localhost:5500/synthesize/b64 \
	  -H "Content-Type: application/json" \
	  -d '{"text":"Xin chào, tôi có thể giúp gì cho quý khách?","lang":"vi"}' \
	  | python3 -m json.tool

test-gateway-health:
	@echo "Test gateway health..."
	curl -s http://localhost:3000/v1/health | python3 -m json.tool

test-chat:
	@echo "Test text chat..."
	curl -s -X POST http://localhost:3000/v1/chat \
	  -H "Content-Type: application/json" \
	  -d '{"text":"Giá phòng Deluxe bao nhiêu?","sessionId":"test-001","hotelId":"hotel-demo-01","preferredLang":"vi"}' \
	  | python3 -m json.tool

test-stt-audio:
	@echo "Test STT với file audio (cần file test.wav)..."
	curl -s -X POST http://localhost:9000/v1/audio/transcriptions \
	  -F "file=@test.wav" \
	  -F "model=large-v3" \
	  -F "response_format=json" \
	  | python3 -m json.tool

# ─── Network helpers ───────────────────────────────────────────────────────────
connect-ollama:
	docker network connect voice-bot-net ollama 2>/dev/null && \
	  echo "Ollama → voice-bot-net" || echo "Already connected / not running"

connect-qdrant:
	docker network connect voice-bot-net qdrant 2>/dev/null && \
	  echo "Qdrant → voice-bot-net" || echo "Already connected / not running"

# ─── GPU monitor ───────────────────────────────────────────────────────────────
gpu:
	watch -n1 nvidia-smi --query-gpu=name,memory.used,memory.free,utilization.gpu --format=csv

# ─── PostgreSQL helpers ────────────────────────────────────────────────────────
connect-postgres:
	docker network connect voice-bot-net postgres-vbot 2>/dev/null && \
	  echo "PostgreSQL → voice-bot-net" || echo "Already connected"

psql:
	docker exec -it postgres-vbot psql -U vbot -d hospitality_vbot

# ─── SSL (self-signed cho LAN) ────────────────────────────────────────────────
ssl-cert:
	@mkdir -p nginx/ssl
	openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
	  -keyout nginx/ssl/key.pem \
	  -out nginx/ssl/cert.pem \
	  -subj "/C=VN/ST=HN/L=Hanoi/O=VBot/CN=vbot.local" \
	  -addext "subjectAltName=IP:$(shell hostname -I | awk '{print $$1}'),DNS:vbot.local,DNS:localhost"
	@echo ""
	@echo "✅ SSL cert created for IP: $(shell hostname -I | awk '{print $$1}')"
	@echo "   Tablet: thêm cert vào Trusted Certificates để bỏ cảnh báo"

# ─── Deploy FE static files ───────────────────────────────────────────────────
deploy-tablet:
	@echo "Build tablet..."
	cd ../hospitality-tablet && npm run build
	docker run --rm -v $(PWD)/../hospitality-tablet/dist:/src \
	  -v nginx-tablet-static:/dst alpine sh -c "cp -r /src/. /dst/"
	@echo "✅ Tablet deployed"

deploy-admin:
	@echo "Build admin..."
	cd ../hospitality-admin && npm run build
	docker run --rm -v $(PWD)/../hospitality-admin/.next:/src \
	  -v nginx-admin-static:/dst alpine sh -c "cp -r /src/. /dst/"
	@echo "✅ Admin deployed"
