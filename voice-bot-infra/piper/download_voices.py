"""
Download Piper voices khi container start lần đầu.
Chỉ download nếu file chưa tồn tại.
"""
import os
import urllib.request
from pathlib import Path

VOICES_DIR = Path(os.getenv("PIPER_VOICES_DIR", "/app/voices"))
VOICES_DIR.mkdir(parents=True, exist_ok=True)

BASE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0"

# Danh sách voices cần thiết cho hospitality
# Thêm/bớt tùy nhu cầu — format: (lang, voice_name, quality)
VOICES = [
    # Tiếng Việt
    ("vi", "vi_VN-vivos-medium"),
    # Tiếng Anh
    ("en", "en_US-lessac-medium"),
    # Tiếng Trung (optional, bỏ comment nếu cần)
    # ("zh", "zh_CN-huayan-medium"),
    # Tiếng Nhật (optional)
    # ("ja", "ja_JP-kokoro-medium"),
    # Tiếng Hàn (optional)
    # ("ko", "ko_KR-kss-medium"),
]

def download_voice(lang: str, voice_name: str):
    """Download .onnx model + .json config cho 1 voice."""
    lang_prefix = lang[:2]
    voice_dir = VOICES_DIR / lang_prefix / voice_name
    voice_dir.mkdir(parents=True, exist_ok=True)

    for ext in [".onnx", ".onnx.json"]:
        dest = voice_dir / f"{voice_name}{ext}"
        if dest.exists():
            print(f"  [skip] {dest.name} already exists")
            continue

        # Path trên HuggingFace repo
        hf_path = f"{lang_prefix}/{voice_name}/{voice_name}{ext}"
        url = f"{BASE_URL}/{hf_path}"

        print(f"  [download] {url}")
        try:
            urllib.request.urlretrieve(url, dest)
            print(f"  [ok] {dest}")
        except Exception as e:
            print(f"  [error] {e} — voice sẽ không khả dụng")

if __name__ == "__main__":
    print(f"Piper voices dir: {VOICES_DIR}")
    for lang, voice_name in VOICES:
        print(f"\nDownloading voice: {voice_name}")
        download_voice(lang, voice_name)
    print("\nDone.")
