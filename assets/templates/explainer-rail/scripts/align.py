"""Word-level timestamps with faster-whisper -> out/words.json"""
import json, subprocess, pathlib, numpy as np
from faster_whisper import WhisperModel
root = pathlib.Path(__file__).resolve().parent.parent
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(root / "public/voice.mp3"), "-ac", "1", "-ar", "16000",
                      "-f", "s16le", "-"], capture_output=True, check=True).stdout
audio = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
model = WhisperModel("small", device="cpu", compute_type="int8")
segs, _ = model.transcribe(audio, word_timestamps=True, language="en")
words = [{"w": w.word.strip(), "s": round(w.start, 3), "e": round(w.end, 3)} for s in segs for w in s.words]
(root / "out/words.json").write_text(json.dumps(words, indent=0))
print(len(words), "words, ends at", words[-1]["e"])
