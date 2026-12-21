FROM python:3.12.16-slim

WORKDIR /app
COPY requirements.txt .
# --no-deps because rapidocr-onnxruntime declares opencv-python, which needs libGL
# (about 200 MB of apt packages); requirements.txt already pins the headless build.
RUN pip install --no-cache-dir --no-deps -r requirements.txt

COPY main.py .
RUN useradd --system --no-create-home ocr

# The PP-OCR onnx weights ship inside the rapidocr-onnxruntime wheel, so the
# container never touches the network at runtime. Fail the build if they are missing.
RUN python -c "import main" && python -c "import rapidocr_onnxruntime, pathlib; \
p = pathlib.Path(rapidocr_onnxruntime.__file__).parent / 'models'; \
assert len(list(p.glob('*.onnx'))) >= 3, list(p.iterdir())"

USER ocr
EXPOSE 8866
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port \"${PORT:-8866}\""]
