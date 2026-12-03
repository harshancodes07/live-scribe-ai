from faster_whisper import WhisperModel

from config import WHISPER_LANGUAGE, WHISPER_MODEL

# int8 on CPU is much faster than the default float32 and loads once at startup
model = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")

def transcribe_audio(audio):
    """audio: a file path, or a 16 kHz mono float32 numpy array."""
    segments , info  = model.transcribe(
        audio,
        beam_size=5,
        language=None if WHISPER_LANGUAGE == "auto" else WHISPER_LANGUAGE,
        vad_filter=True,  # skip silence so long recordings don't hallucinate/stall
    )

    transcript = " ".join(segment.text.strip() for segment in segments)

    return transcript.strip()
if __name__ == "__main__":
    result = transcribe_audio("test_audio.m4a")

    print("Transcript:", result )
