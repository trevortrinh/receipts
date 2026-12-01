"""Writes phone-sized receipt photos for the OCR and pipeline benchmarks.

Each image is a synthetic eval receipt scaled onto a 3024x4032 (12 MP) noisy
background with a small tilt, saved as a JPEG of about the size an iPhone
writes. Every image differs, so uploads never deduplicate by hash.

    uv run --python 3.12 --with pillow==13.0.0 --with numpy==2.5.5 \
        scripts/bench_images.py --count 40 --out .bench/images
"""

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

CASES_DIR = Path(__file__).resolve().parent.parent / "evals" / "cases"
WIDTH, HEIGHT = 3024, 4032


def background(rng: np.random.Generator) -> Image.Image:
    base = rng.integers(90, 160, size=3)
    gradient = np.linspace(-25, 25, HEIGHT)[:, None, None]
    noise = rng.normal(0, 14, size=(HEIGHT, WIDTH, 3))
    pixels = np.clip(base + gradient + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(pixels).filter(ImageFilter.GaussianBlur(1.2))


def photo(receipt: Image.Image, seed: int) -> Image.Image:
    rng = np.random.default_rng(seed)
    scale = min(WIDTH * 0.75 / receipt.width, HEIGHT * 0.9 / receipt.height)
    paper = receipt.resize(
        (int(receipt.width * scale), int(receipt.height * scale)), Image.LANCZOS
    ).convert("RGB")
    mask = Image.new("L", paper.size, 255)
    angle = float(rng.uniform(-4, 4))
    paper = paper.rotate(angle, expand=True, resample=Image.BICUBIC, fillcolor=(0, 0, 0))
    mask = mask.rotate(angle, expand=True)
    canvas = background(rng)
    x = (WIDTH - paper.width) // 2 + int(rng.integers(-60, 60))
    y = (HEIGHT - paper.height) // 2 + int(rng.integers(-60, 60))
    canvas.paste(paper, (max(0, x), max(0, y)), mask)
    sensor = rng.normal(0, 3, size=(HEIGHT, WIDTH, 3))
    return Image.fromarray(np.clip(np.asarray(canvas) + sensor, 0, 255).astype(np.uint8))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=40)
    parser.add_argument("--out", type=Path, default=Path(".bench/images"))
    args = parser.parse_args()

    receipts = [Image.open(p) for p in sorted(CASES_DIR.glob("*/image.png"))]
    args.out.mkdir(parents=True, exist_ok=True)
    for i in range(args.count):
        path = args.out / f"bench_{i:03d}.jpg"
        photo(receipts[i % len(receipts)], seed=i).save(path, quality=90)
        print(path, f"{path.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
