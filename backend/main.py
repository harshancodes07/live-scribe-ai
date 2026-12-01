import asyncio
import os
import tempfile

from fastapi import FastAPI, UploadFile , File , HTTPException , WebSocket , WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

import ai
from config import CORS_ORIGINS, LIVE_CHUNK_SECONDS, MAX_UPLOAD_MB
from recorder import Recorder, RecorderError
from transcription import transcribe_audio

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    # default: any local Vite port (5173, 5174, ...)
    allow_origin_regex=None if CORS_ORIGINS else r"http://(localhost|127\.0\.0\.1):\d+",
    allow_credentials=False,  # no cookies or auth are used
    allow_methods=["*"],
    allow_headers=["*"],
)

recorder = Recorder()

NO_SPEECH = (
    "No speech detected. For the microphone, check that your terminal/editor "
    "has microphone access. For system audio, set the Mac's sound output to "
    "the Multi-Output Device."
)


@app.exception_handler(ai.AIError)
def ai_error(request, exc):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(RecorderError)
def recorder_error(request, exc):
    return JSONResponse(status_code=409, content={"detail": str(exc)})


class Question(BaseModel):
    transcript : str = Field(min_length=1)
    question : str = Field(min_length=1)

@app.get("/")
def home ():
    return {"message" : "Livescribe is running..."}

@app.post("/ask")
def ask_ai(data : Question ):
    answer = ai.ask(data.transcript, data.question)
    return {
        "question" : data.question ,
        "answer" : answer
    }
@app.post("/transcribe")
def transcribe(file: UploadFile = File(...)):
    # sync def so FastAPI runs Whisper/Ollama in a threadpool instead of blocking the server
    if file.size and file.size > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File is larger than {MAX_UPLOAD_MB} MB.")

    suffix = os.path.splitext(file.filename or "")[1] or ".wav"
    limit = MAX_UPLOAD_MB * 1024 * 1024
    too_big = False
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        audio_path = tmp.name
        written = 0
        # read in chunks so the limit holds even when the size header is missing or wrong
        while chunk := file.file.read(1024 * 1024):
            written += len(chunk)
            if written > limit:
                too_big = True
                break
            tmp.write(chunk)
    if too_big:
        os.remove(audio_path)
        raise HTTPException(status_code=413, detail=f"File is larger than {MAX_UPLOAD_MB} MB.")

    try:
        transcript = transcribe_audio(audio_path)
    except Exception:
        raise HTTPException(status_code=400, detail="Could not read audio file. Is it a valid audio format?")
    finally:
        os.remove(audio_path)

    if not transcript:
        raise HTTPException(status_code=422, detail="No speech detected in the audio.")

    answer = ai.explain(transcript)

    return {
        "filename": file.filename,
        "transcript": transcript,
        "answer" : answer
    }

@app.post("/record/start")
def record_start(source: str = "mic"):
    recorder.start(source)
    return {"recording": True}

@app.post("/record/stop")
def record_stop():
    transcript = transcribe_audio(recorder.stop())
    if not transcript:
        raise HTTPException(status_code=422, detail=NO_SPEECH)
    return {"transcript": transcript, "answer": ai.explain(transcript)}

@app.get("/record/status")
def record_status():
    return {"recording": recorder.recording, "seconds": recorder.seconds}

@app.websocket("/ws/live")
async def live(ws: WebSocket, source: str = "mic"):
    """Starts recording `source` (mic, system or both) on connect, streams a transcript segment every few
    seconds, and sends the full transcript + explanation when the client
    sends "stop"."""
    await ws.accept()
    try:
        recorder.start(source)
    except RecorderError as e:
        await ws.send_json({"type": "error", "detail": str(e)})
        await ws.close()
        return

    stop = asyncio.Event()

    async def wait_for_stop():
        try:
            while await ws.receive_text() != "stop":
                pass
        except WebSocketDisconnect:
            pass
        stop.set()

    async def send_levels():
        while not stop.is_set():
            await ws.send_json({"type": "level", "value": round(recorder.level(), 4)})
            await asyncio.sleep(0.12)

    listener = asyncio.create_task(wait_for_stop())
    meter = asyncio.create_task(send_levels())

    async def flush():
        text = await asyncio.to_thread(transcribe_audio, recorder.drain())
        if text:
            await ws.send_json({"type": "segment", "text": text})

    try:
        while not stop.is_set():
            try:
                await asyncio.wait_for(stop.wait(), timeout=LIVE_CHUNK_SECONDS)
            except asyncio.TimeoutError:
                await flush()
        await flush()
        # live segments are a preview; words get cut at chunk boundaries, so
        # the final transcript comes from the whole recording
        await ws.send_json({"type": "status", "detail": "Finalizing transcript..."})
        transcript = await asyncio.to_thread(transcribe_audio, recorder.stop())
        if not transcript:
            await ws.send_json({"type": "error", "detail": NO_SPEECH})
            return
        try:
            answer = await asyncio.to_thread(ai.explain, transcript)
        except ai.AIError as e:
            answer = None
            await ws.send_json({"type": "error", "detail": str(e)})
        await ws.send_json({"type": "final", "transcript": transcript, "answer": answer})
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        listener.cancel()
        meter.cancel()
        if recorder.recording:
            recorder.stop()
        try:
            await ws.close()
        except RuntimeError:
            pass

@app.get("/health")
def health():
    return {
        "status": "healthy",
        "service": "Livescribe AI "
    }
