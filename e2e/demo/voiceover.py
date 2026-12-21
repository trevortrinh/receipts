"""
Generate beat-level Kokoro af_heart narration clips from e2e/demo/script.json.
Each beat pairs `speak` (phonetically clean TTS text) with `display` (clean SRT text).
"""

import json
import os
import wave
from pathlib import Path

import numpy as np
from kokoro_onnx import Kokoro

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT_DIR = Path(os.environ.get("DEMO_OUT_DIR", str(ROOT / "e2e" / "demo-out")))
SCRIPT_PATH = HERE / "script.json"
DEFAULT_KOKORO_DIR = (
	Path.home()
	/ ".gemini"
	/ "antigravity-cli"
	/ "brain"
	/ "4684af7f-0e59-4b5a-832c-66ded1067761"
	/ "scratch"
	/ "kokoro"
)
KOKORO_DIR = Path(os.environ.get("KOKORO_DIR", str(DEFAULT_KOKORO_DIR)))
MODEL = KOKORO_DIR / "kokoro-v1.0.onnx"
VOICES = KOKORO_DIR / "voices-v1.0.bin"
VO_DIR = OUT_DIR / "voiceover"

VOICE = os.environ.get("KOKORO_VOICE", "af_heart")
SPEED = float(os.environ.get("KOKORO_SPEED", "1.02"))


def trim_silence(samples: np.ndarray, sr: int, thresh: float = 0.008) -> np.ndarray:
	idx = np.where(np.abs(samples) > thresh)[0]
	if len(idx) == 0:
		return samples
	start = max(0, idx[0] - int(sr * 0.035))
	end = min(len(samples), idx[-1] + int(sr * 0.075))
	return samples[start:end]


def write_wav(path: Path, samples: np.ndarray, sr: int) -> None:
	peak = float(np.max(np.abs(samples)))
	if peak > 0:
		samples = samples * (0.84 / peak)
	pcm = np.clip(samples * 32767.0, -32768, 32767).astype(np.int16)
	with wave.open(str(path), "wb") as wf:
		wf.setnchannels(1)
		wf.setsampwidth(2)
		wf.setframerate(sr)
		wf.writeframes(pcm.tobytes())


def main() -> None:
	if not MODEL.exists() or not VOICES.exists():
		raise FileNotFoundError(
			f"Kokoro weights not found in {KOKORO_DIR}. "
			"Set KOKORO_DIR to a directory containing kokoro-v1.0.onnx and voices-v1.0.bin."
		)
	VO_DIR.mkdir(parents=True, exist_ok=True)
	beats = json.loads(SCRIPT_PATH.read_text(encoding="utf-8"))
	kokoro = Kokoro(str(MODEL), str(VOICES))
	manifest: dict[str, dict] = {}
	total = 0.0
	for beat in beats:
		beat_id = beat["id"]
		samples, sr = kokoro.create(beat["speak"], voice=VOICE, speed=SPEED, lang="en-us")
		samples = trim_silence(np.asarray(samples, dtype=np.float32), sr)
		wav_path = VO_DIR / f"{beat_id}.wav"
		write_wav(wav_path, samples, sr)
		dur = round(len(samples) / sr, 3)
		total += dur
		manifest[beat_id] = {
			"segment": beat["segment"],
			"duration": dur,
			"sampleRate": sr,
			"path": str(wav_path),
			"speak": beat["speak"],
			"display": beat["display"],
		}
		print(f"  {beat_id:18s} -> {dur:5.2f}s")
	manifest_path = OUT_DIR / "voiceover-manifest.json"
	manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
	print(f"Generated {len(beats)} beats, {total:.2f}s total speech -> {manifest_path}")


if __name__ == "__main__":
	main()
