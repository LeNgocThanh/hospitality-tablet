# ─── Stage 1: Builder ────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

# Cài pnpm
RUN npm install -g pnpm@latest

# Copy package files trước để tận dụng layer cache
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# Copy toàn bộ source
COPY . .

# Build webpack bundle
RUN pnpm nest build gateway

# ─── Stage 2: Production ──────────────────────────────────────────────────────
FROM node:22-alpine AS production

WORKDIR /app

RUN npm install -g pnpm@latest

# Chỉ copy production dependencies
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

# Copy webpack bundle từ builder
COPY --from=builder /app/dist/apps/gateway ./dist/apps/gateway

# Copy tsconfig (cần cho tsconfig-paths runtime)
COPY tsconfig.json ./

# Non-root user
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
USER appuser

EXPOSE 3000

CMD ["node", "dist/apps/gateway/main.js"]
