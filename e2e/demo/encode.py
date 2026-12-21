"""
Build the complete receipts demo media suite from e2e/demo-out/timeline.json:
  1. docs/media/demo.srt (and copy in e2e/demo-out/demo.srt)
  2. Transparent 2880x380 rounded dark-pill caption PNGs + Railway chapter pill PNG
  3. Master audio (Kokoro voiceover loudnorm -16 LUFS + sidechain-ducked ambient bed)
  4. e2e/demo-out/demo-master.mp4 (2880x1800, 60fps, BT.709, CRF 14, soft mov_text eng)
  5. e2e/demo-out/demo-captions.mp4 (2880x1800, 60fps, BT.709, CRF 14, burned-in pills)
  6. docs/media/demo.mp4 (2880x1800, soft mov_text eng, strictly < 10 MB)
  7. e2e/demo-out/verify/ (3-frame contact sheets per segment + burned-in spot checks)
"""

import json
import os
import shutil
import subprocess
import textwrap
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT_DIR = Path(os.environ.get("DEMO_OUT_DIR", str(ROOT / "e2e" / "demo-out")))
DOCS_MEDIA = ROOT / "docs" / "media"

TIMELINE_PATH = OUT_DIR / "timeline.json"
MUSIC_PATH = OUT_DIR / "bg-music.wav"
SRT_DOCS = DOCS_MEDIA / "demo.srt"
SRT_OUT = OUT_DIR / "demo.srt"
CUES_JSON = OUT_DIR / "srt-cues.json"
SUB_PNG_DIR = OUT_DIR / "sub-pngs"
RAIL_PILL_PNG = OUT_DIR / "railway-chapter.png"
VERIFY_DIR = OUT_DIR / "verify"
VO_WAV = OUT_DIR / "final-vo.wav"
MASTER_M4A = OUT_DIR / "final-audio.m4a"
STITCHED_MP4 = OUT_DIR / "stitched-video.mp4"
OUT_MASTER = OUT_DIR / "demo-master.mp4"
OUT_BURNED = OUT_DIR / "demo-captions.mp4"
OUT_COMPACT = DOCS_MEDIA / "demo.mp4"

MAX_COMPACT_BYTES = 9_600_000


def fmt_srt_time(sec: float) -> str:
	sec = max(0.0, sec)
	ms = int(round(sec * 1000))
	h, ms = divmod(ms, 3_600_000)
	m, ms = divmod(ms, 60_000)
	s, ms = divmod(ms, 1000)
	return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def wrap_two_lines(text: str, width: int = 44) -> str:
	words = text.split()
	lines = textwrap.wrap(text, width=width, break_long_words=False, break_on_hyphens=False)
	if len(lines) == 2:
		best = lines
		best_diff = abs(len(lines[0]) - len(lines[1]))
		for i in range(1, len(words)):
			a = " ".join(words[:i])
			b = " ".join(words[i:])
			if len(a) <= width and len(b) <= width:
				diff = abs(len(a) - len(b))
				if diff < best_diff:
					best_diff = diff
					best = [a, b]
		lines = best
	return "\n".join(lines)


def split_into_cues(text: str, max_chars: int = 86, line_width: int = 44) -> list[str]:
	words = text.split()
	if len(textwrap.wrap(text, width=line_width, break_long_words=False)) <= 2:
		return [wrap_two_lines(text, line_width)]
	# Try widening slightly first so a single sentence fits cleanly on 2 lines without orphan tails.
	if len(text) <= 94 and len(textwrap.wrap(text, width=48, break_long_words=False)) <= 2:
		return [wrap_two_lines(text, 48)]
	# Split into balanced chunks preferring clause/sentence boundaries.
	target_chunks = max(2, (len(text) + max_chars - 1) // max_chars)
	if target_chunks == 2:
		best_split = len(words) // 2
		best_score = float("inf")
		for i in range(2, len(words) - 1):
			a = " ".join(words[:i])
			b = " ".join(words[i:])
			if (
				len(textwrap.wrap(a, width=line_width, break_long_words=False)) <= 2
				and len(textwrap.wrap(b, width=line_width, break_long_words=False)) <= 2
			):
				diff = abs(len(a) - len(b))
				bonus = 24 if words[i - 1].endswith((".", "!", "?", "—", ",")) else 0
				score = diff - bonus
				if score < best_score:
					best_score = score
					best_split = i
		a = " ".join(words[:best_split])
		b = " ".join(words[best_split:])
		if (
			len(textwrap.wrap(a, width=line_width, break_long_words=False)) <= 2
			and len(textwrap.wrap(b, width=line_width, break_long_words=False)) <= 2
		):
			return [wrap_two_lines(a, line_width), wrap_two_lines(b, line_width)]
	chunks: list[str] = []
	cur: list[str] = []
	for w in words:
		candidate = " ".join([*cur, w])
		wrapped = textwrap.wrap(candidate, width=line_width, break_long_words=False)
		if len(wrapped) <= 2 and len(candidate) <= max_chars:
			cur.append(w)
			if w.endswith((".", "!", "?", "—")) and len(" ".join(cur)) >= 24:
				chunks.append(" ".join(cur))
				cur = []
		else:
			if cur:
				chunks.append(" ".join(cur))
			cur = [w]
	if cur:
		chunks.append(" ".join(cur))
	if len(chunks) >= 2 and len(chunks[-1]) < 16:
		merged = f"{chunks[-2]} {chunks[-1]}"
		if len(textwrap.wrap(merged, width=48, break_long_words=False)) <= 2:
			chunks[-2] = merged
			chunks.pop()
	return [wrap_two_lines(c, 48 if len(textwrap.wrap(c, width=line_width, break_long_words=False)) > 2 else line_width) for c in chunks]


def build_srt(cues: list[dict]) -> list[dict]:
	srt_items: list[dict] = []
	for c in cues:
		start = float(c["startSec"])
		dur = float(c["durationSec"])
		chunks = split_into_cues(c["display"])
		weights = [max(1, len(ch.replace("\n", " "))) for ch in chunks]
		total_w = sum(weights)
		t = start
		for idx, (ch, w) in enumerate(zip(chunks, weights, strict=True)):
			cdur = dur * (w / total_w)
			end = start + dur if idx == len(chunks) - 1 else t + cdur - 0.03
			srt_items.append(
				{
					"index": len(srt_items) + 1,
					"beat": c["id"],
					"segment": c["segment"],
					"start": round(t, 3),
					"end": round(max(t + 0.35, end), 3),
					"text": ch,
				}
			)
			t += cdur
	for i in range(len(srt_items) - 1):
		if srt_items[i]["end"] > srt_items[i + 1]["start"] - 0.02:
			srt_items[i]["end"] = round(
				max(srt_items[i]["start"] + 0.25, srt_items[i + 1]["start"] - 0.02), 3
			)

	lines: list[str] = []
	for item in srt_items:
		lines.append(str(item["index"]))
		lines.append(f"{fmt_srt_time(item['start'])} --> {fmt_srt_time(item['end'])}")
		lines.append(item["text"])
		lines.append("")
	content = "\n".join(lines)
	DOCS_MEDIA.mkdir(parents=True, exist_ok=True)
	SRT_DOCS.write_text(content, encoding="utf-8")
	SRT_OUT.write_text(content, encoding="utf-8")
	CUES_JSON.write_text(json.dumps(srt_items, indent=2), encoding="utf-8")
	print(f"Wrote {len(srt_items)} SRT cues -> {SRT_DOCS}")
	return srt_items


def render_overlays() -> None:
	pw = str(ROOT / "e2e" / "node_modules" / "@playwright" / "test")
	script = f"""
import fs from "node:fs";
import path from "node:path";
import {{ chromium }} from {json.dumps(pw)};

const cues = JSON.parse(fs.readFileSync({json.dumps(str(CUES_JSON))}, "utf8"));
const outDir = {json.dumps(str(SUB_PNG_DIR))};
fs.rmSync(outDir, {{ recursive: true, force: true }});
fs.mkdirSync(outDir, {{ recursive: true }});

const b = await chromium.launch({{ args: ["--disable-dev-shm-usage"] }});
const ctx = await b.newContext({{ viewport: {{ width: 1440, height: 190 }}, deviceScaleFactor: 2 }});
const p = await ctx.newPage();
for (const c of cues) {{
	const html = c.text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/\\n/g, "<br/>");
	await p.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
		html, body {{
			margin: 0; padding: 0; width: 1440px; height: 190px;
			background: transparent; overflow: hidden;
			display: flex; align-items: flex-end; justify-content: center;
			padding-bottom: 34px; box-sizing: border-box;
		}}
		.pill {{
			max-width: 980px;
			padding: 11px 24px;
			border-radius: 16px;
			background: rgba(15, 23, 42, 0.88);
			border: 1px solid rgba(255, 255, 255, 0.16);
			box-shadow: 0 10px 26px -8px rgba(0, 0, 0, 0.42);
			color: #ffffff;
			font: 500 20px/1.38 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
			letter-spacing: -0.01em;
			text-align: center;
			text-wrap: balance;
		}}
	</style></head><body><div class="pill">${{html}}</div></body></html>`);
	const fp = path.join(outDir, `sub_${{String(c.index).padStart(3, "0")}}.png`);
	await p.screenshot({{ path: fp, omitBackground: true }});
}}

// Top bar + chapter pill for the Railway deploy segment (matches HUD styling).
const rctx = await b.newContext({{ viewport: {{ width: 1440, height: 64 }}, deviceScaleFactor: 2 }});
const rp = await rctx.newPage();
await rp.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
	html, body {{
		margin: 0; padding: 0; width: 1440px; height: 64px;
		background: transparent; overflow: hidden;
		font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
	}}
	.bar {{
		position: absolute; top: 0; left: 0; height: 3px; width: 92%;
		background: linear-gradient(90deg, #5038c8, #8c7cf0);
	}}
	.cap {{
		position: absolute; top: 10px; left: 50%; transform: translateX(-50%);
		height: 32px; display: flex; align-items: center; gap: 9px;
		padding: 0 14px 0 7px; border-radius: 999px;
		background: rgba(15, 23, 42, 0.9); color: #f8fafc;
		font-size: 13px; font-weight: 500; line-height: 1; letter-spacing: -0.01em;
		white-space: nowrap;
		box-shadow: 0 8px 22px -8px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.14);
	}}
	.badge {{
		display: inline-flex; align-items: center; justify-content: center;
		height: 20px; padding: 0 8px; border-radius: 999px;
		background: #5038c8; color: #fff;
		font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums;
	}}
</style></head><body>
	<div class="bar"></div>
	<div class="cap"><span class="badge">8 / 8</span><span>Deploy on Railway</span></div>
</body></html>`);
await rp.screenshot({{ path: {json.dumps(str(RAIL_PILL_PNG))}, omitBackground: true }});

await b.close();
console.log("Rendered", cues.length, "transparent 2880x380 caption PNGs + Railway pill");
"""
	subprocess.run(["bun", "-e", script], check=True)


def run(cmd: list[str]) -> None:
	print("+", " ".join(cmd[:10]), ("..." if len(cmd) > 10 else ""))
	subprocess.run(cmd, check=True)


def ffprobe_duration(path: Path) -> float:
	out = subprocess.check_output(
		[
			"ffprobe",
			"-v",
			"error",
			"-show_entries",
			"format=duration",
			"-of",
			"default=noprint_wrappers=1:nokey=1",
			str(path),
		],
		text=True,
	)
	return float(out.strip())


def build_contact_sheets(srt_items: list[dict], total: float) -> None:
	if VERIFY_DIR.exists():
		shutil.rmtree(VERIFY_DIR)
	VERIFY_DIR.mkdir(parents=True, exist_ok=True)

	# Group cues by segment and capture 3 representative frames per segment.
	segments: dict[str, list[dict]] = {}
	for item in srt_items:
		segments.setdefault(item["segment"], []).append(item)

	frame_paths: list[Path] = []
	for seg_name, items in segments.items():
		s = max(0.05, items[0]["start"] + 0.15)
		e = min(total - 0.15, items[-1]["end"] - 0.15)
		m = (s + e) / 2.0
		for label, ts in [("a", s), ("b", m), ("c", e)]:
			out_png = VERIFY_DIR / f"{seg_name}_{label}.png"
			subprocess.run(
				[
					"ffmpeg",
					"-y",
					"-loglevel",
					"error",
					"-ss",
					f"{ts:.3f}",
					"-i",
					str(OUT_BURNED),
					"-frames:v",
					"1",
					"-vf",
					"scale=960:600",
					str(out_png),
				],
				check=True,
			)
			frame_paths.append(out_png)

	# Build compact 3x4 contact sheets (up to 12 tiles per sheet).
	per_sheet = 12
	for sheet_idx in range(0, len(frame_paths), per_sheet):
		batch = frame_paths[sheet_idx : sheet_idx + per_sheet]
		if not batch:
			continue
		inputs = [arg for p in batch for arg in ("-i", str(p))]
		n = len(batch)
		cols = 3
		rows = (n + cols - 1) // cols
		labels = "".join(f"[{i}:v]" for i in range(n))
		layout_parts = [f"{(i % cols) * 960}_{(i // cols) * 600}" for i in range(n)]
		sheet_path = VERIFY_DIR / f"sheet_{sheet_idx // per_sheet + 1}.png"
		if n == 1:
			shutil.copy(batch[0], sheet_path)
		else:
			run(
				[
					"ffmpeg",
					"-y",
					"-loglevel",
					"error",
					*inputs,
					"-filter_complex",
					f"{labels}xstack=inputs={n}:layout={'|'.join(layout_parts)}:fill=black[out]",
					"-map",
					"[out]",
					str(sheet_path),
				]
			)
		print(f"Verification sheet ({rows}x{cols}): {sheet_path}")

	# Also extract one full-res 2880x1800 spot check of the longest 2-line caption cue.
	longest = max(srt_items, key=lambda c: len(c["text"]))
	spot_ts = min(total - 0.15, (longest["start"] + longest["end"]) / 2.0)
	spot_path = VERIFY_DIR / "caption-spot-fullres.png"
	subprocess.run(
		[
			"ffmpeg",
			"-y",
			"-loglevel",
			"error",
			"-ss",
			f"{spot_ts:.3f}",
			"-i",
			str(OUT_BURNED),
			"-frames:v",
			"1",
			str(spot_path),
		],
		check=True,
	)
	print(f"Full-res caption spot check ({longest['beat']} @ {spot_ts:.2f}s): {spot_path}")


def main() -> None:
	tl = json.loads(TIMELINE_PATH.read_text(encoding="utf-8"))
	app_dur = float(tl["appDuration"])
	rail_path = Path(tl["railwayPath"]) if tl.get("railwayPath") else None
	rail_dur = float(tl["railwayDuration"]) if rail_path and rail_path.exists() else 0.0
	outro_path = Path(tl["outroPath"])
	outro_dur = float(tl["outroDuration"])
	total = float(tl["totalDuration"])
	cues = tl["cues"]
	concat_path = tl["concatPath"]

	print(
		f"Timeline: app={app_dur:.3f}s, railway={rail_dur:.3f}s, outro={outro_dur:.3f}s, "
		f"total={total:.3f}s, {len(cues)} beats, {tl['frameCount']} frames (avg {tl['avgFps']} fps)"
	)

	srt_items = build_srt(cues)
	render_overlays()

	# 1. Ambient music bed sized to full duration + tail.
	run(
		[
			"uv",
			"run",
			"--offline",
			"--with",
			"numpy",
			"python3",
			str(HERE / "music.py"),
			f"{total + 5.0:.1f}",
			str(MUSIC_PATH),
		]
	)

	# 2. Voiceover stem + sidechain-ducked mix.
	inputs: list[str] = []
	filters: list[str] = []
	labels: list[str] = []
	for i, c in enumerate(cues):
		inputs += ["-i", c["path"]]
		ms = int(round(c["startSec"] * 1000))
		filters.append(f"[{i}:a]aresample=48000,pan=stereo|c0=c0|c1=c0,adelay={ms}|{ms}[v{i}]")
		labels.append(f"[v{i}]")
	vo_fc = (
		";".join(filters)
		+ f";{''.join(labels)}amix=inputs={len(cues)}:normalize=0:dropout_transition=0,"
		+ "highpass=f=75,equalizer=f=3200:t=q:w=1.2:g=1.4,"
		+ "loudnorm=I=-16:TP=-1.5:LRA=8[vo]"
	)
	run(
		[
			"ffmpeg",
			"-y",
			"-loglevel",
			"error",
			*inputs,
			"-filter_complex",
			vo_fc,
			"-map",
			"[vo]",
			"-t",
			f"{total:.3f}",
			"-ar",
			"48000",
			"-ac",
			"2",
			str(VO_WAV),
		]
	)

	fade_st = max(0.0, total - 3.0)
	mix_fc = (
		f"[1:a]aresample=48000,volume=0.20,afade=t=in:st=0:d=1.6,afade=t=out:st={fade_st:.2f}:d=3.0[mus];"
		f"[0:a]asplit=2[vm][vs];"
		f"[mus][vs]sidechaincompress=threshold=0.02:ratio=5.5:attack=70:release=480:makeup=1.0[md];"
		f"[vm][md]amix=inputs=2:normalize=0:dropout_transition=0,"
		f"alimiter=limit=0.92:attack=5:release=60[out]"
	)
	run(
		[
			"ffmpeg",
			"-y",
			"-loglevel",
			"error",
			"-i",
			str(VO_WAV),
			"-i",
			str(MUSIC_PATH),
			"-filter_complex",
			mix_fc,
			"-map",
			"[out]",
			"-t",
			f"{total:.3f}",
			"-c:a",
			"aac",
			"-b:a",
			"192k",
			"-ar",
			"48000",
			"-ac",
			"2",
			str(MASTER_M4A),
		]
	)

	# 3. Stitch segments cleanly (2880x1800, 60fps, full->tv BT.709, yuv420p) into a lossless/near-lossless intermediate.
	app_fade_out = max(0.0, app_dur - 0.30)
	vid_inputs = ["-f", "concat", "-safe", "0", "-i", concat_path]
	fc_parts: list[str] = [
		f"[0:v]fps=60,tpad=stop_mode=clone:stop_duration=1,trim=duration={app_dur:.6f},setpts=PTS-STARTPTS,"
		"scale=2880:1800:in_range=full:out_range=tv:out_color_matrix=bt709,setsar=1,format=yuv420p,"
		f"fade=t=out:st={app_fade_out:.3f}:d=0.30:color=#13111c[v0]"
	]
	concat_labels = ["[v0]"]
	idx = 1

	if rail_path and rail_dur > 0:
		rail_fade_out = max(0.0, rail_dur - 0.30)
		vid_inputs += ["-i", str(rail_path), "-i", str(RAIL_PILL_PNG)]
		rail_idx = idx
		pill_idx = idx + 1
		idx += 2
		fc_parts.append(
			f"[{rail_idx}:v]fps=60,scale=2880:1800:force_original_aspect_ratio=decrease:flags=lanczos,"
			"pad=2880:1800:(ow-iw)/2:(oh-ih)/2:color=#13111c,setsar=1,"
			f"scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p,"
			f"trim=duration={rail_dur:.6f},setpts=PTS-STARTPTS[vrail_base];"
			f"[vrail_base][{pill_idx}:v]overlay=0:0:format=auto,"
			f"fade=t=in:st=0:d=0.30:color=#13111c,"
			f"fade=t=out:st={rail_fade_out:.3f}:d=0.30:color=#0f0d1a[vrail]"
		)
		concat_labels.append("[vrail]")

	outro_fade_out = max(0.0, outro_dur - 0.45)
	vid_inputs += ["-loop", "1", "-framerate", "60", "-t", f"{outro_dur:.6f}", "-i", str(outro_path)]
	outro_idx = idx
	fc_parts.append(
		f"[{outro_idx}:v]fps=60,scale=2880:1800:in_range=full:out_range=tv:out_color_matrix=bt709,"
		f"setsar=1,format=yuv420p,trim=duration={outro_dur:.6f},setpts=PTS-STARTPTS,"
		f"fade=t=in:st=0:d=0.35:color=#0f0d1a,"
		f"fade=t=out:st={outro_fade_out:.3f}:d=0.45:color=#0f0d1a[voutro]"
	)
	concat_labels.append("[voutro]")

	fc_parts.append(
		f"{''.join(concat_labels)}concat=n={len(concat_labels)}:v=1:a=0[vout]"
	)
	bt709_args = [
		"-profile:v",
		"high",
		"-level",
		"5.2",
		"-x264-params",
		"colorprim=bt709:transfer=bt709:colormatrix=bt709",
		"-colorspace",
		"bt709",
		"-color_primaries",
		"bt709",
		"-color_trc",
		"bt709",
		"-color_range",
		"tv",
		"-pix_fmt",
		"yuv420p",
	]
	run(
		[
			"ffmpeg",
			"-y",
			"-loglevel",
			"error",
			*vid_inputs,
			"-filter_complex",
			";".join(fc_parts),
			"-map",
			"[vout]",
			"-c:v",
			"libx264",
			"-preset",
			"medium",
			"-crf",
			"14",
			*bt709_args,
			"-t",
			f"{total:.3f}",
			"-an",
			str(STITCHED_MP4),
		]
	)

	# 4. Soft-subtitle CRF 14 master.
	run(
		[
			"ffmpeg",
			"-y",
			"-loglevel",
			"error",
			"-i",
			str(STITCHED_MP4),
			"-i",
			str(MASTER_M4A),
			"-i",
			str(SRT_DOCS),
			"-map",
			"0:v:0",
			"-map",
			"1:a:0",
			"-map",
			"2:s:0",
			"-c:v",
			"copy",
			"-c:a",
			"copy",
			"-c:s",
			"mov_text",
			"-metadata:s:s:0",
			"language=eng",
			"-disposition:s:0",
			"default",
			"-t",
			f"{total:.3f}",
			"-movflags",
			"+faststart",
			str(OUT_MASTER),
		]
	)

	# 5. Burned-in captions CRF 14 master (2880x380 rounded dark-pill PNGs at y=1420).
	ov_inputs = ["-i", str(OUT_MASTER)]
	ov_filters: list[str] = []
	prev = "0:v"
	for i, item in enumerate(srt_items):
		png = SUB_PNG_DIR / f"sub_{item['index']:03d}.png"
		ov_inputs += ["-i", str(png)]
		nxt = f"o{i}"
		ov_filters.append(
			f"[{prev}][{i + 1}:v]overlay=0:1420:enable='between(t,{item['start']:.3f},{item['end']:.3f})'[{nxt}]"
		)
		prev = nxt
	run(
		[
			"ffmpeg",
			"-y",
			"-loglevel",
			"error",
			*ov_inputs,
			"-filter_complex",
			";".join(ov_filters),
			"-map",
			f"[{prev}]",
			"-map",
			"0:a:0",
			"-c:v",
			"libx264",
			"-preset",
			"medium",
			"-crf",
			"14",
			*bt709_args,
			"-c:a",
			"copy",
			"-movflags",
			"+faststart",
			str(OUT_BURNED),
		]
	)

	# 6. Compact soft-sub docs/media/demo.mp4 strictly under 10 MB (try full 2880x1800 60fps first).
	attempts = [
		("2880:1800", 60, 22, "slow", "192k"),
		("2880:1800", 60, 25, "slow", "128k"),
		("2880:1800", 30, 24, "slow", "128k"),
		("2560:1600", 30, 24, "slow", "128k"),
		("1920:1200", 30, 24, "slow", "128k"),
	]
	chosen = None
	for scale, fps, crf, preset, ab in attempts:
		level = "5.2" if scale == "2880:1800" and fps == 60 else "5.1"
		compact_bt709 = [
			"-profile:v",
			"high",
			"-level",
			level,
			"-x264-params",
			"colorprim=bt709:transfer=bt709:colormatrix=bt709",
			"-colorspace",
			"bt709",
			"-color_primaries",
			"bt709",
			"-color_trc",
			"bt709",
			"-color_range",
			"tv",
			"-pix_fmt",
			"yuv420p",
		]
		run(
			[
				"ffmpeg",
				"-y",
				"-loglevel",
				"error",
				"-i",
				str(STITCHED_MP4),
				"-i",
				str(MASTER_M4A),
				"-i",
				str(SRT_DOCS),
				"-map",
				"0:v:0",
				"-map",
				"1:a:0",
				"-map",
				"2:s:0",
				"-vf",
				f"fps={fps},scale={scale}:flags=lanczos",
				"-c:v",
				"libx264",
				"-preset",
				preset,
				"-crf",
				str(crf),
				*compact_bt709,
				*(
					["-c:a", "copy"]
					if ab == "192k"
					else ["-c:a", "aac", "-b:a", ab, "-ar", "48000", "-ac", "2"]
				),
				"-c:s",
				"mov_text",
				"-metadata:s:s:0",
				"language=eng",
				"-disposition:s:0",
				"default",
				"-t",
				f"{total:.3f}",
				"-movflags",
				"+faststart",
				str(OUT_COMPACT),
			]
		)
		size = OUT_COMPACT.stat().st_size
		print(f"Compact attempt {scale} {fps}fps crf={crf} audio={ab} -> {size / 1024 / 1024:.2f} MB")
		if size <= MAX_COMPACT_BYTES:
			chosen = (scale, fps, crf, ab, size)
			break
	if chosen is None:
		raise RuntimeError(
			f"Could not compress {OUT_COMPACT} under {MAX_COMPACT_BYTES} bytes."
		)

	build_contact_sheets(srt_items, total)

	master_dur = ffprobe_duration(OUT_MASTER)
	compact_dur = ffprobe_duration(OUT_COMPACT)
	print(
		f"\nOutputs ready:\n"
		f"  Compact soft-sub: {OUT_COMPACT} ({chosen[4] / 1024 / 1024:.2f} MB, "
		f"{chosen[0]} {chosen[1]}fps crf={chosen[2]} aac={chosen[3]}, {compact_dur:.3f}s)\n"
		f"  CRF 14 soft-sub:  {OUT_MASTER} ({OUT_MASTER.stat().st_size / 1024 / 1024:.2f} MB, {master_dur:.3f}s)\n"
		f"  CRF 14 burned-in: {OUT_BURNED} ({OUT_BURNED.stat().st_size / 1024 / 1024:.2f} MB)\n"
		f"  Sidecar SRT:      {SRT_DOCS} ({len(srt_items)} cues)\n"
		f"  Drift (MP4 - timeline): {master_dur - total:+.3f}s"
	)


if __name__ == "__main__":
	main()
