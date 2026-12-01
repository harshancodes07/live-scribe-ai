import os

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "tiny")
# language code like "en"; "auto" lets Whisper guess (unreliable with tiny)
WHISPER_LANGUAGE = os.getenv("WHISPER_LANGUAGE", "en")
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "gemma3:1b")
# device index or a substring of the device name
AUDIO_DEVICE = os.getenv("AUDIO_DEVICE", "BlackHole")
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "100"))
LIVE_CHUNK_SECONDS = float(os.getenv("LIVE_CHUNK_SECONDS", "5"))
# Browsers allowed to call the API. The default allows any local Vite dev
# port; set a comma-separated list of exact origins before deploying.
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]
