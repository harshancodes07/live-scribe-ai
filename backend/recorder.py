import threading

import numpy as np
import sounddevice as sd

from config import AUDIO_DEVICE

WHISPER_RATE = 16000
SOURCES = ("mic", "system", "both")


class RecorderError(Exception):
    pass


def find_device(spec=AUDIO_DEVICE):
    """Resolve a device index or name substring to an input device index."""
    if str(spec).isdigit():
        return int(spec)
    for i, dev in enumerate(sd.query_devices()):
        if spec.lower() in dev["name"].lower() and dev["max_input_channels"] > 0:
            return i
    raise RecorderError(
        f'Audio input "{spec}" not found. Install BlackHole 2ch or set AUDIO_DEVICE.'
    )


def default_mic():
    device = sd.default.device[0]
    if device is None or device < 0:
        raise RecorderError("No microphone found.")
    return device


def to_whisper(audio, rate):
    """Downmix to mono and resample to 16 kHz float32."""
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    if rate != WHISPER_RATE and len(audio):
        n = int(len(audio) * WHISPER_RATE / rate)
        audio = np.interp(
            np.linspace(0, len(audio), n, endpoint=False),
            np.arange(len(audio)),
            audio,
        )
    return audio.astype(np.float32)


def mix(tracks):
    """Sum 16 kHz mono tracks of slightly different lengths."""
    tracks = [t for t in tracks if len(t)]
    if not tracks:
        return np.zeros(0, dtype=np.float32)
    out = np.zeros(max(len(t) for t in tracks), dtype=np.float32)
    for t in tracks:
        out[: len(t)] += t
    return np.clip(out, -1, 1)


class _Input:
    """One input stream buffered in memory."""

    def __init__(self, device):
        info = sd.query_devices(device)
        self.rate = int(info["default_samplerate"])
        self.chunks = []  # full recording
        self.pending = []  # since last drain()
        self.stream = sd.InputStream(
            device=device,
            samplerate=self.rate,
            channels=min(2, info["max_input_channels"]),
            dtype="float32",
            callback=self._callback,
        )

    def _callback(self, indata, frames, time, status):
        self.chunks.append(indata.copy())
        self.pending.append(indata.copy())

    def take(self, attr):
        chunks = getattr(self, attr)
        setattr(self, attr, [])
        if not chunks:
            return np.zeros(0, dtype=np.float32)
        return to_whisper(np.concatenate(chunks), self.rate)


class Recorder:
    """Records the microphone, system audio (BlackHole), or both mixed."""

    def __init__(self):
        self._lock = threading.Lock()
        self._inputs = []

    @property
    def recording(self):
        return bool(self._inputs)

    @property
    def seconds(self):
        with self._lock:
            return max(
                (sum(len(c) for c in i.chunks) / i.rate for i in self._inputs),
                default=0.0,
            )

    def start(self, source="mic"):
        if self.recording:
            raise RecorderError("Already recording.")
        if source not in SOURCES:
            raise RecorderError(f"Unknown source {source!r}. Use one of {SOURCES}.")
        devices = []
        if source in ("mic", "both"):
            devices.append(default_mic())
        if source in ("system", "both"):
            devices.append(find_device())

        inputs = [_Input(d) for d in devices]
        try:
            for i in inputs:
                i.stream.start()
        except Exception as e:
            for i in inputs:
                i.stream.close()
            raise RecorderError(f"Could not open audio input: {e}")
        self._inputs = inputs

    def level(self):
        """Loudness (RMS) of the most recent audio block, 0..1."""
        with self._lock:
            blocks = [i.pending[-1] for i in self._inputs if i.pending]
        if not blocks:
            return 0.0
        return float(max(np.sqrt(np.mean(b**2)) for b in blocks))

    def drain(self):
        """Audio recorded since the last drain(), as 16 kHz mono."""
        with self._lock:
            return mix([i.take("pending") for i in self._inputs])

    def stop(self):
        """Stop and return the full recording as 16 kHz mono."""
        if not self.recording:
            raise RecorderError("Not recording.")
        for i in self._inputs:
            i.stream.stop()
            i.stream.close()
        with self._lock:
            audio = mix([i.take("chunks") for i in self._inputs])
            self._inputs = []
        return audio
