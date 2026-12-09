"""Generate voiceover with edge-tts. Swap for a real recording: just drop public/voice.mp3."""
import json, subprocess, sys, pathlib, shutil
root = pathlib.Path(__file__).resolve().parent.parent
cfg = json.loads((root / "script.json").read_text(encoding="utf-8"))
text = " ".join(c["text"] for c in cfg["chapters"])
(root / "out").mkdir(exist_ok=True)
(root / "out/vo.txt").write_text(text, encoding="utf-8")
edge_bin = shutil.which("edge-tts") or str(pathlib.Path.home() / ".local" / "bin" / "edge-tts")
subprocess.run([edge_bin, "--voice", cfg["voice"], f"--rate={cfg['rate']}", "-f", str(root / "out/vo.txt"),
                "--write-media", str(root / "public/voice.mp3")], check=True)
print("wrote public/voice.mp3")
