FROM python:3.11-slim

WORKDIR /app

# Cài piper-tts + fastapi để wrap thành REST
RUN apt-get update && apt-get install -y \
    curl \
    libsndfile1 \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir \
    piper-tts \
    fastapi \
    uvicorn[standard] \
    python-multipart \
    pydantic

# Copy voice download script và server
COPY download_voices.py .
COPY server.py .

# Tạo thư mục voices
RUN mkdir -p /app/voices

EXPOSE 5500

# Download voices khi start (nếu chưa có), rồi chạy server
CMD ["sh", "-c", "python download_voices.py && uvicorn server:app --host 0.0.0.0 --port 5500"]
