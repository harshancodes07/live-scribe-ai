# LiveScribe AI

A local-first AI companion for meetings and lectures. It lives in a small floating orb, listens to your microphone and/or your Mac's system audio, transcribes what it hears in near real time, explains it, and answers questions about it. Speech-to-text and the language model both run on your machine, so audio never leaves your laptop.

<p align="center">
  <img src="docs/screenshots/welcome.png" width="31%" alt="Welcome screen" />
  <img src="docs/screenshots/listening.png" width="31%" alt="Listening to system audio with a live waveform and transcript" />
  <img src="docs/screenshots/conversation.png" width="31%" alt="Transcript, explanation and follow-up Q&A" />
</p>

## Features

- **Live transcription** from the microphone, system audio (Zoom, YouTube, lecture videos) or both, with text appearing every few seconds and a waveform driven by the real input level.
- **File upload** for existing recordings (`.m4a`, `.mp3`, `.wav`, `.mp4`).
- **Explanations and Q&A:** an automatic plain-language explanation, quick actions (Summarize, Key points, Explain simply, Next steps) and free-form questions about the transcript.
- **Floating assistant UI:** a draggable orb whose motion shows its state (idle, listening, processing, error) that expands into a compact panel. Sessions are saved in the browser.
- **Fully local:** [faster-whisper](https://github.com/SYSTRAN/faster-whisper) for transcription and [Ollama](https://ollama.com) (`gemma3:1b`) for the AI.

## Architecture

```
┌────────────────────┐   HTTP / WebSocket    ┌───────────────────────────┐
│  React + Vite UI   │ ────────────────────▶ │  FastAPI backend          │
│  floating widget   │ ◀──────────────────── │                           │
└────────────────────┘   segments, levels    │  Recorder ─ sounddevice ──┼─▶ mic / BlackHole 2ch
                                             │  transcription ─ Whisper  │
                                             │  ai ─ Ollama (gemma3:1b)  │
                                             └───────────────────────────┘
```

| Path | |
|---|---|
| `backend/main.py` | API routes and the `/ws/live` WebSocket |
| `backend/recorder.py` | Captures mic and/or BlackHole, resamples to 16 kHz mono, mixes sources |
| `backend/transcription.py` | faster-whisper (int8, CPU, VAD filter) |
| `backend/ai.py` | Ollama client with `explain` and `ask` prompts; failures raise `AIError` (503) |
| `backend/config.py` | Settings from environment variables |
| `frontend/src/App.tsx` | Widget state machine, dragging, live session, Q&A |
| `frontend/src/api.ts`, `sessions.ts` | Backend client and local session storage |

### Design decisions

- **Live preview, accurate final.** While recording, 5-second chunks are transcribed for instant feedback. Chunk edges cut words in half, so when you stop, the whole recording is transcribed once more for the saved transcript.
- **Local models, small footprint.** `tiny` Whisper in int8 plus `gemma3:1b` run comfortably on a 16 GB MacBook Air. Both are one environment variable away from larger models.
- **Errors are errors.** Ollama being down returns a 503 with a clear message instead of a fake "answer"; unreadable audio, silence and oversized files each get their own status code.
- **Uploads are bounded.** The size limit is enforced while streaming, so a missing or wrong `Content-Length` can't bypass it, and temp files are always removed.

## Quick start (macOS)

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

### Capturing system audio

Microphone mode works out of the box (macOS will ask for microphone permission). To record what your Mac *plays*, route it through [BlackHole 2ch](https://existential.audio/blackhole/):

1. `brew install blackhole-2ch`
2. Open **Audio MIDI Setup**, click **+** → **Create Multi-Output Device**, and tick both your speakers/headphones and **BlackHole 2ch**, so you can still hear the audio.
3. In **System Settings → Sound → Output**, choose the **Multi-Output Device**.

Check the routing without the app: play something and run `cd backend && .venv/bin/python capture_audio.py`. It warns you if the recording is silent.

## Configuration

Environment variables for the backend:

| Variable | Default | |
|---|---|---|
| `WHISPER_MODEL` | `tiny` | `base` or `small` are more accurate but slower |
| `WHISPER_LANGUAGE` | `en` | Spoken language code, or `auto` to detect |
| `OLLAMA_URL` | `http://localhost:11434` | |
| `OLLAMA_MODEL` | `gemma3:1b` | |
| `AUDIO_DEVICE` | `BlackHole` | System-audio input device index or name |
| `MAX_UPLOAD_MB` | `100` | |
| `LIVE_CHUNK_SECONDS` | `5` | How often live text updates |
| `CORS_ORIGINS` | *(any local port)* | Comma-separated allowed origins; set this when deploying |

Frontend: set `VITE_API_URL` if the backend isn't on `http://127.0.0.1:8000`.

## API

| Endpoint | |
|---|---|
| `POST /transcribe` | Upload audio (`file`) → `{transcript, answer}` |
| `POST /ask` | `{transcript, question}` → `{answer}` |
| `POST /record/start?source=`, `POST /record/stop`, `GET /record/status` | Record without live updates (`source`: `mic`, `system`, `both`) |
| `WS /ws/live?source=` | Recording starts on connect. The server sends `level`, `segment`, `status` and finally `final` messages; send `"stop"` to end. |

Errors: `400` unreadable audio, `409` recording already started or not running, `413` file too large, `422` no speech detected, `503` Ollama unavailable.

## Limitations

- **A web page can't float over other apps.** The widget floats within the browser tab; a true system-wide overlay needs a desktop shell (see the roadmap).
- **No authentication.** The API is built for `localhost`. Put it behind auth and set `CORS_ORIGINS` before exposing it.
- **Small models make mistakes.** `tiny` Whisper mishears names and noisy audio; `gemma3:1b` can be shallow. Transcripts are passed to the model verbatim, so text spoken in a recording can influence its answers (the model has no tools or secrets to misuse).
- **One recording at a time**, and system-audio capture is macOS-only (BlackHole).
- **Sessions live in the browser's `localStorage`**, not on the server.

## Roadmap

- Wrap the UI in [Tauri](https://tauri.app) for an always-on-top, transparent, system-wide floating window, with the Python backend as a sidecar process.
- Streaming Ollama responses and speaker labels.
- Backend tests and CI.
