"""
Synthesize a warm, calm ambient background track (pure NumPy).
Key: F major, ~76 BPM, progression: Fmaj9 -> Dm9 -> Bbmaj7 -> C6/9.
"""

import sys
import wave
from pathlib import Path

import numpy as np

SR = 48000
BPM = 76.0
BEAT = 60.0 / BPM
BAR = BEAT * 4.0

CHORDS = [
	(41, [53, 57, 60, 64, 67], [(0.5, 72, 1.5), (2.5, 74, 1.2)]),
	(38, [50, 57, 60, 64, 65], [(0.5, 76, 1.5), (2.5, 72, 1.2)]),
	(46, [50, 57, 62, 65, 69], [(0.5, 74, 1.5), (2.5, 69, 1.2)]),
	(48, [52, 55, 57, 62, 67], [(0.5, 72, 1.6), (2.75, 67, 1.0)]),
]


def m2hz(midi: float) -> float:
	return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def ep_note(freq: float, dur: float, sr: int = SR, vel: float = 1.0) -> np.ndarray:
	n = int(dur * sr)
	t = np.arange(n, dtype=np.float32) / sr
	env_atk = 1.0 - np.exp(-t / 0.014)
	env_body = np.exp(-t / (dur * 0.62))
	env_tine = np.exp(-t / 0.16)
	env_end = np.clip((dur - t) / 0.12, 0.0, 1.0)
	mod = 0.28 * np.sin(2.0 * np.pi * freq * t) * env_tine
	body = (
		np.sin(2.0 * np.pi * freq * t + mod)
		+ 0.16 * np.sin(2.0 * np.pi * freq * 2.0 * t) * np.exp(-t / 0.9)
		+ 0.04 * np.sin(2.0 * np.pi * freq * 3.0 * t) * env_tine
	)
	return (body * env_atk * env_body * env_end * vel).astype(np.float32)


def pad_chord(midis: list[int], dur: float, sr: int = SR) -> tuple[np.ndarray, np.ndarray]:
	n = int(dur * sr)
	t = np.arange(n, dtype=np.float32) / sr
	env = np.sin(np.pi * np.clip(t / dur, 0.0, 1.0)) ** 0.55
	env_atk = 1.0 - np.exp(-t / 0.55)
	left = np.zeros(n, dtype=np.float32)
	right = np.zeros(n, dtype=np.float32)
	for idx, m in enumerate(midis):
		f = m2hz(m)
		det = 1.0 + (idx - 2) * 0.0012
		s_l = np.sin(2.0 * np.pi * f * det * t) + 0.12 * np.sin(4.0 * np.pi * f * det * t)
		s_r = np.sin(2.0 * np.pi * f / det * t + 0.4) + 0.12 * np.sin(
			4.0 * np.pi * f / det * t + 0.2
		)
		pan = 0.35 + 0.3 * (idx / max(1, len(midis) - 1))
		left += s_l * (1.0 - pan)
		right += s_r * pan
	amp = 0.11 * env * env_atk
	return left * amp, right * amp


def apply_reverb(left: np.ndarray, right: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
	taps_ms = [97, 151, 223, 331, 449, 613]
	gains = [0.22, 0.18, 0.14, 0.11, 0.08, 0.05]
	rl = np.copy(left)
	rr = np.copy(right)
	for i, (ms, g) in enumerate(zip(taps_ms, gains, strict=True)):
		d = int(SR * ms / 1000.0)
		if d < len(left):
			if i % 2 == 0:
				rl[d:] += right[:-d] * g
				rr[d:] += left[:-d] * (g * 0.85)
			else:
				rl[d:] += left[:-d] * (g * 0.85)
				rr[d:] += right[:-d] * g
	return rl, rr


def generate(duration_s: float, out_path: Path) -> None:
	total = int((duration_s + 2.0) * SR)
	left = np.zeros(total, dtype=np.float32)
	right = np.zeros(total, dtype=np.float32)

	bars = int(np.ceil((duration_s + 1.5) / BAR))
	for b in range(bars):
		bass_m, midis, melody = CHORDS[b % len(CHORDS)]
		start = int(b * BAR * SR)
		pl, pr = pad_chord(midis, BAR * 1.18)
		end = min(total, start + len(pl))
		left[start:end] += pl[: end - start]
		right[start:end] += pr[: end - start]

		bass_sig = ep_note(m2hz(bass_m), BAR * 0.92, vel=0.14)
		bend = min(total, start + len(bass_sig))
		left[start:bend] += bass_sig[: bend - start]
		right[start:bend] += bass_sig[: bend - start]

		for i, m in enumerate(midis):
			offset = int((i * 0.055) * SR)
			note = ep_note(m2hz(m), BAR * 0.96, vel=0.085 if i > 0 else 0.1)
			ns = start + offset
			ne = min(total, ns + len(note))
			if ns < total:
				pan = 0.25 + 0.5 * (i / max(1, len(midis) - 1))
				left[ns:ne] += note[: ne - ns] * (1.0 - pan * 0.55)
				right[ns:ne] += note[: ne - ns] * (0.45 + pan * 0.55)

		if b >= 1:
			for beat_off, m, dur_b in melody:
				ns = start + int(beat_off * BEAT * SR)
				note = ep_note(m2hz(m), dur_b * BEAT * 1.3, vel=0.048)
				ne = min(total, ns + len(note))
				if ns < total:
					left[ns:ne] += note[: ne - ns] * 0.65
					right[ns:ne] += note[: ne - ns] * 0.85

	n_out = int(duration_s * SR)
	left = left[:n_out]
	right = right[:n_out]
	left, right = apply_reverb(left, right)

	t = np.arange(n_out, dtype=np.float32) / SR
	left *= 0.92 + 0.08 * np.sin(2.0 * np.pi * 0.13 * t)
	right *= 0.92 + 0.08 * np.sin(2.0 * np.pi * 0.13 * t + 0.7)

	fi = min(n_out, int(1.8 * SR))
	fo = min(n_out, int(3.5 * SR))
	left[:fi] *= np.linspace(0.0, 1.0, fi) ** 1.5
	right[:fi] *= np.linspace(0.0, 1.0, fi) ** 1.5
	left[-fo:] *= np.linspace(1.0, 0.0, fo) ** 1.8
	right[-fo:] *= np.linspace(1.0, 0.0, fo) ** 1.8

	peak = max(float(np.max(np.abs(left))), float(np.max(np.abs(right))))
	if peak > 0:
		gain = 0.70 / peak
		left *= gain
		right *= gain

	stereo = np.stack([left, right], axis=1)
	pcm = np.clip(stereo * 32767.0, -32768, 32767).astype(np.int16)
	out_path.parent.mkdir(parents=True, exist_ok=True)
	with wave.open(str(out_path), "wb") as wf:
		wf.setnchannels(2)
		wf.setsampwidth(2)
		wf.setframerate(SR)
		wf.writeframes(pcm.tobytes())
	print(f"Wrote ambient bed: {out_path} ({duration_s:.1f}s stereo 48kHz)")


if __name__ == "__main__":
	dur = float(sys.argv[1]) if len(sys.argv) > 1 else 100.0
	out = Path(sys.argv[2])
	generate(dur, out)
