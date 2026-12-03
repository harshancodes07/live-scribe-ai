"""Command-line check that system audio reaches BlackHole.

Play something on the Mac (with output set to the Multi-Output Device),
run this script, and press ENTER to stop.
"""
import soundfile as sf

from recorder import WHISPER_RATE, Recorder

OUTPUT_FILE = "system_audio_test.wav"

recorder = Recorder()
recorder.start()
print("Recording system audio...")
print("Press ENTER to stop recording.")
input()
audio = recorder.stop()

sf.write(OUTPUT_FILE, audio, WHISPER_RATE)
peak = float(abs(audio).max()) if len(audio) else 0.0
print(f"Recording saved to {OUTPUT_FILE} ({len(audio) / WHISPER_RATE:.1f}s, peak {peak:.3f})")
if peak < 0.001:
    print("Warning: recording is silent. Set the Mac's sound output to the Multi-Output Device.")
