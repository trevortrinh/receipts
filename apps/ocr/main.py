import io
import os
import threading
from contextlib import asynccontextmanager
from importlib.metadata import version

import numpy as np
from fastapi import FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from rapidocr_onnxruntime import RapidOCR

Image.MAX_IMAGE_PIXELS = 100_000_000
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
# iPhone photos with an HDR gain map decode as MPO, a multi-picture JPEG.
ALLOWED_FORMATS = {"JPEG", "MPO", "PNG", "WEBP"}

# onnxruntime defaults to a thread per core it can see, which in a container is
# every host core rather than the CPU limit. Each step waits for its slowest
# thread, so any other load on the host stalls it: on a busy 16 vCPU host that
# default read photos 2 to 3 times slower than 4 threads did.
OCR_THREADS = int(os.environ.get("OCR_THREADS", "4"))
# One process with a semaphore, not uvicorn workers: the kernel hands each
# keep-alive connection to one worker, so some workers queue while others idle.
OCR_CONCURRENCY = int(os.environ.get("OCR_CONCURRENCY", "2"))

engine = RapidOCR(intra_op_num_threads=OCR_THREADS)
engine_slots = threading.BoundedSemaphore(OCR_CONCURRENCY)


class BadInput(Exception):
    pass


@asynccontextmanager
async def lifespan(_: FastAPI):
    # The first onnxruntime call allocates arenas and is several times slower.
    engine(np.full((64, 256, 3), 255, dtype=np.uint8))
    yield


app = FastAPI(lifespan=lifespan)


@app.exception_handler(BadInput)
async def bad_input(_: Request, exc: BadInput):
    return JSONResponse({"error": str(exc)}, status_code=400)


@app.exception_handler(RequestValidationError)
async def missing_field(_: Request, __: RequestValidationError):
    return JSONResponse({"error": "multipart field 'file' is required"}, status_code=400)


def decode(data: bytes) -> Image.Image:
    if not data:
        raise BadInput("empty file")
    if len(data) > MAX_UPLOAD_BYTES:
        raise BadInput("file too large")
    try:
        img = Image.open(io.BytesIO(data))
        if img.format not in ALLOWED_FORMATS:
            raise BadInput("unsupported image type, expected jpeg, png or webp")
        img = ImageOps.exif_transpose(img)
        return img.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, SyntaxError) as e:
        raise BadInput("cannot decode image, expected a valid jpeg, png or webp") from e


def clamp(v: float) -> float:
    return min(1.0, max(0.0, v))


def reading_order(quads: list[np.ndarray]) -> list[int]:
    """Indices top to bottom, then left to right. A tilted receipt drifts in y
    across a row, so a plain (y, x) sort interleaves rows. Deskew the quad
    centres by the median text angle, then group on the deskewed y."""
    top = np.array([q[1] - q[0] for q in quads])
    height = np.array([np.linalg.norm(q[3] - q[0]) for q in quads])
    long = np.hypot(top[:, 0], top[:, 1]) > 2 * height
    angle = np.median(np.arctan2(top[long, 1], top[long, 0])) if long.any() else 0.0
    cos, sin = np.cos(angle), np.sin(angle)
    centres = np.array([q.mean(axis=0) for q in quads])
    xs = cos * centres[:, 0] + sin * centres[:, 1]
    ys = -sin * centres[:, 0] + cos * centres[:, 1]
    tolerance = np.median(height) / 2

    rows: list[list[int]] = []
    for i in np.argsort(ys):
        if rows and ys[i] - np.mean(ys[rows[-1]]) <= tolerance:
            rows[-1].append(int(i))
        else:
            rows.append([int(i)])
    return [i for row in rows for i in sorted(row, key=lambda i: xs[i])]


def run_ocr(img: Image.Image) -> list[dict]:
    w, h = img.size
    with engine_slots:
        result, _ = engine(np.asarray(img)[:, :, ::-1])
    if not result:
        return []
    quads = [np.asarray(r[0], dtype=float) for r in result]
    lines = []
    for i in reading_order(quads):
        (x0, y0), (x1, y1) = quads[i].min(axis=0), quads[i].max(axis=0)
        lines.append(
            {
                "text": result[i][1],
                "box": [clamp(x0 / w), clamp(y0 / h), clamp(x1 / w), clamp(y1 / h)],
                "confidence": clamp(float(result[i][2])),
            }
        )
    return lines


@app.get("/health")
async def health():
    return {"ok": True}


@app.post("/ocr")
def ocr(file: UploadFile = File(...)):
    img = decode(file.file.read(MAX_UPLOAD_BYTES + 1))
    width, height = img.size
    return {
        "engine": "rapidocr-onnxruntime",
        "engine_version": version("rapidocr-onnxruntime"),
        "pages": [{"width": width, "height": height, "lines": run_ocr(img)}],
    }
