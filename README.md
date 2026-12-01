# LiveScribe AI

Local AI assistant for meetings and lectures. Transcribe an audio file or your Mac's system audio live, get an explanation, and ask questions about what was said. Everything runs locally: [faster-whisper](https://github.com/SYSTRAN/faster-whisper) for speech-to-text, [Ollama](https://ollama.com) for the AI.

## Setup

**1. Ollama**

```sh
ollama pull gemma3:1b
```

**2. Backend** (Python 3.12)

```sh
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --reload
```

Runs on http://127.0.0.1:8000. The Whisper model downloads on first start.

**3. Frontend**

```sh
cd frontend
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173).

## Capturing system audio (macOS)

Live mode can record your **microphone**, your **system audio**, or **both** (for online meetings). System audio means whatever your Mac is playing (Zoom, YouTube, a lecture video) through [BlackHole 2ch](https://existential.audio/blackhole/).

1. Install BlackHole 2ch: `brew install blackhole-2ch`
2. Open **Audio MIDI Setup**, click **+** → **Create Multi-Output Device**, and tick both your speakers/headphones and **BlackHole 2ch**. This lets you hear the audio while LiveScribe records it.
3. In **System Settings → Sound → Output**, select the **Multi-Output Device**.

To check that the routing works without the app, play something and run:

```sh
cd backend && .venv/bin/python capture_audio.py
```

It warns you if the recording is silent.

## Configuration

Set these environment variables before starting the backend:

| Variable | Default | |
|---|---|---|
| `WHISPER_MODEL` | `tiny` | `base` or `small` are more accurate but slower |
| `WHISPER_LANGUAGE` | `en` | Spoken language code, or `auto` to detect |
| `OLLAMA_URL` | `http://localhost:11434` | |
| `OLLAMA_MODEL` | `gemma3:1b` | |
| `AUDIO_DEVICE` | `BlackHole` | Input device index or name |
| `MAX_UPLOAD_MB` | `100` | |
| `LIVE_CHUNK_SECONDS` | `5` | How often live text updates |

Frontend: set `VITE_API_URL` if the backend isn't on `http://127.0.0.1:8000`.

## API

| Endpoint | |
|---|---|
| `POST /transcribe` | Upload audio (`file`) → `{transcript, answer}` |
| `POST /ask` | `{transcript, question}` → `{answer}` |
| `POST /record/start`, `POST /record/stop`, `GET /record/status` | Record system audio without live updates |
| `WS /ws/live` | Recording starts when you connect. The server sends `segment` messages as text comes in, and you send `"stop"` to end. You then get a `final` message with the full transcript and explanation. |

Errors: `400` unreadable audio, `409` recording already started or not running, `413` file too large, `422` no speech detected, `503` Ollama unavailable.
