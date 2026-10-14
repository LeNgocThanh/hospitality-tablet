"""
Piper TTS — REST API wrapper
Endpoints:
  GET  /health
  GET  /voices          — list available voices
  POST /synthesize      — text → WAV audio (bytes)
  POST /synthesize/b64  — text → base64 WAV
"""
import io
import os
import base64
import subprocess
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

app = FastAPI(title="Piper TTS", version="1.0.0")

VOICES_DIR = Path(os.getenv("PIPER_VOICES_DIR", "/app/voices"))

# Map ngôn ngữ → voice mặc định
DEFAULT_VOICES: dict[str, str] = {
    "vi": "vi_VN-vivos-medium",
    "en": "en_US-lessac-medium",
    "zh": "zh_CN-huayan-medium",
    "ja": "ja_JP-kokoro-medium",
    "ko": "ko_KR-kss-medium",
}


def get_voice_path(voice_name: str) -> Optional[Path]:
    """Tìm file .onnx của voice trong VOICES_DIR."""
    lang = voice_name[:2]
    path = VOICES_DIR / lang / voice_name / f"{voice_name}.onnx"
    return path if path.exists() else None


def list_available_voices() -> list[str]:
    voices = []
    for onnx_file in VOICES_DIR.rglob("*.onnx"):
        if not onnx_file.name.endswith(".onnx.json"):
            voices.append(onnx_file.stem)
    return sorted(voices)


def synthesize_audio(text: str, voice_name: str, speed: float = 1.0) -> bytes:
    """Gọi piper CLI, trả về WAV bytes."""
    model_path = get_voice_path(voice_name)
    if model_path is None:
        raise HTTPException(
            status_code=404,
            detail=f"Voice '{voice_name}' not found. "
                   f"Available: {list_available_voices()}"
        )

    cmd = [
        "piper",
        "--model", str(model_path),
        "--output-raw",          # raw PCM → ta wrap thành WAV
        "--length-scale", str(1.0 / speed),  # speed > 1 = nhanh hơn
    ]

    try:
        result = subprocess.run(
            cmd,
            input=text.encode("utf-8"),
            capture_output=True,
            timeout=30,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="TTS timeout")

    if result.returncode != 0:
        raise HTTPException(
            status_code=500,
            detail=f"Piper error: {result.stderr.decode()}"
        )

    # Wrap raw PCM (22050Hz, 16-bit, mono) thành WAV
    pcm = result.stdout
    return _pcm_to_wav(pcm, sample_rate=22050)


def _pcm_to_wav(pcm: bytes, sample_rate: int = 22050) -> bytes:
    """Thêm WAV header vào raw PCM data."""
    import struct
    num_channels = 1
    bits_per_sample = 16
    byte_rate = sample_rate * num_channels * bits_per_sample // 8
    block_align = num_channels * bits_per_sample // 8
    data_size = len(pcm)
    chunk_size = 36 + data_size

    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF", chunk_size, b"WAVE",
        b"fmt ", 16, 1,             # PCM
        num_channels, sample_rate,
        byte_rate, block_align,
        bits_per_sample,
        b"data", data_size,
    )
    return header + pcm


# ─── Models ───────────────────────────────────

class SynthesizeRequest(BaseModel):
    text: str
    lang: Optional[str] = "vi"       # "vi" | "en" | "zh" | ...
    voice: Optional[str] = None      # override lang default
    speed: Optional[float] = 1.0    # 0.5 = chậm, 2.0 = nhanh


# ─── Endpoints ────────────────────────────────

@app.get("/health")
def health():
    voices = list_available_voices()
    return {
        "status": "ok",
        "voices_available": len(voices),
        "voices": voices,
    }


@app.get("/voices")
def get_voices():
    return {"voices": list_available_voices()}


@app.post("/synthesize", response_class=Response)
def synthesize(req: SynthesizeRequest):
    """Trả về WAV binary — dùng khi stream audio trực tiếp."""
    voice_name = req.voice or DEFAULT_VOICES.get(req.lang, "en_US-lessac-medium")
    wav = synthesize_audio(req.text, voice_name, req.speed or 1.0)
    return Response(content=wav, media_type="audio/wav")


@app.post("/synthesize/b64")
def synthesize_b64(req: SynthesizeRequest):
    """Trả về base64 WAV — tiện cho REST JSON response."""
    voice_name = req.voice or DEFAULT_VOICES.get(req.lang, "en_US-lessac-medium")
    wav = synthesize_audio(req.text, voice_name, req.speed or 1.0)
    return {
        "audio_b64": base64.b64encode(wav).decode(),
        "format": "wav",
        "sample_rate": 22050,
        "voice": voice_name,
        "lang": req.lang,
    }
