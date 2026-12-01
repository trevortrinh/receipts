# receipts

Upload receipt photos and get back reviewed, categorized expenses with the amount you can write off. OCR reads each photo, Claude extracts the fields, and the review screen shows where on the photo each value came from.

## Run it locally

You need [Bun](https://bun.sh), [just](https://just.systems), and Docker (OrbStack works).

1. Create `.env` at the repo root with your Anthropic API key:

   ```bash
   ANTHROPIC_API_KEY=your-key-here
   ```

2. Install dependencies and start Postgres, object storage, Phoenix, and the OCR service:

   ```bash
   just install
   just infra
   ```

   The first `just infra` builds the OCR image, which takes a few minutes.

3. Start the API, worker, and web app:

   ```bash
   just dev
   ```

4. Open <http://localhost:5173> and drop in a receipt photo. It reaches **Needs review** or **Extracted** in a few seconds.

To upload from the command line instead, run `just upload path/to/photo.jpg`. To fill the app with sample data, run `just upload-samples`. It uploads the openly licensed receipt photos committed under `evals/cases/`. To upload your own photos, keep them in `samples/receipts/` and run `just upload-samples samples/receipts`. Git ignores `samples/`, so private photos stay out of the repository.

## Commands

Run `just` to list every command. The common ones:

| Command                          | What it does                                                    |
| -------------------------------- | --------------------------------------------------------------- |
| `just dev`                       | API, worker, and web dev server with reload                     |
| `just infra` / `just infra-down` | Start or stop the Docker services. Data volumes are kept.       |
| `just test`                      | All test suites. Creates the `receipts_test` database first.    |
| `just check`                     | Biome lint and format check, then typecheck every package       |
| `just fmt`                       | Fix lint and formatting                                         |
| `just eval`                      | Run the eval set against the configured model                   |
| `just psql`                      | Open `psql` on the app database                                 |
| `just db-generate`               | Generate a migration after you edit `apps/api/src/db/schema.ts` |

## Configuration

Every setting except the API key has a default that matches `docker-compose.yml`. Set a variable in `.env` only to change it.

| Variable                                    | Default                                                | Purpose                                                                     |
| ------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                         | none                                                   | Claude API key                                                              |
| `EXTRACT_MODEL`                             | `claude-haiku-5-5`                                     | Model for extraction                                                        |
| `EXTRACT_EFFORT`                            | `low`                                                  | Effort level: `low`, `medium`, `high`, `xhigh`, or `max`                    |
| `PROMPT_VERSION`                            | `v3`                                                   | Prompt in `packages/extractor/src/prompts/`                                 |
| `DATABASE_URL`                              | `postgres://receipts:receipts@localhost:5432/receipts` | Postgres                                                                    |
| `S3_ENDPOINT`                               | `http://localhost:9000`                                | S3-compatible storage (RustFS locally)                                      |
| `S3_BUCKET`                                 | `receipts`                                             | Bucket for uploaded photos, created on startup                              |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | `receipts` / `receipts-secret`                         | Storage credentials                                                         |
| `S3_REGION`                                 | `us-east-1`                                            | Storage region                                                              |
| `OCR_URL`                                   | `http://localhost:8866`                                | OCR service                                                                 |
| `OTEL_EXPORTER_OTLP_ENDPOINT`               | `http://localhost:6006`                                | Phoenix, for traces                                                         |
| `ROLE`                                      | `all`                                                  | `api`, `worker`, or `all` in one process                                    |
| `HOST`                                      | `127.0.0.1`                                            | API bind address; set `0.0.0.0` when deploying (Railway)                    |
| `PORT`                                      | `3000`                                                 | API port                                                                    |
| `WEB_ORIGIN`                                | `http://localhost:5173`                                | Another origin allowed to send writes to the API                            |
| `WORKER_CONCURRENCY`                        | `4`                                                    | Jobs one worker process runs at once                                        |
| `FAKE_EXTRACTOR`                            | `false`                                                | Replace the Claude call with a fixed answer. OCR still runs. For load tests |
| `OCR_CONCURRENCY`                           | `2`                                                    | OCR service: photos read at once, about 500 MB each                         |
| `OCR_THREADS`                               | `4`                                                    | OCR service: onnxruntime threads per photo                                  |
| `OCR_REPLICAS`                              | `1`                                                    | Docker Compose only: OCR containers behind `ocr-lb`                         |

To try a stronger model, set `EXTRACT_MODEL=claude-opus-5-5` and `EXTRACT_EFFORT=medium`, then rerun a receipt from its review page. Each model, effort, and prompt combination is stored as its own run, so you can compare them.

## Scaling

Throughput is set by configuration, not code. Every knob is in the table above.

- **OCR in one container.** It reads `OCR_CONCURRENCY` photos at once, each with `OCR_THREADS` onnxruntime threads. Keep their product at or below the container's vCPUs, and allow about 500 MB of memory per photo. The defaults, 2 photos of 4 threads, fit an 8 vCPU container.
- **More OCR containers.** Set `OCR_REPLICAS` in `.env` and run `just infra`. The replicas publish no port. The `ocr-lb` proxy owns port 8866, finds the replicas by service name, and spreads requests across them, so `OCR_URL` does not change.
- **Workers.** Each worker process runs `WORKER_CONCURRENCY` jobs at once. Run more processes with `ROLE=worker`. A job mostly waits on OCR and Claude, so concurrency is cheap. To keep OCR busy, run about as many job slots across all processes as OCR photos per second times job seconds, about 8 for the default OCR. Each of those jobs waits up to 2 seconds for pg-boss to poll after the previous one, so a job slot finishes at most one job every 2 seconds.

To measure a change, make test photos and run the load tools:

```bash
uv run --python 3.12 --with pillow==13.0.0 --with numpy==2.5.5 scripts/bench_images.py
bun scripts/bench-ocr.ts --concurrency 4 --requests 32 --docker receipts-ocr-1
FAKE_EXTRACTOR=1 just api   # in another shell, against an empty database
bun scripts/bench-pipeline.ts
```

`bench-ocr.ts` reports images per second, p50 and p95 latency, errors, and the CPU and memory of the containers you name. `bench-pipeline.ts` uploads every photo and times the queue until every run finishes. The [extraction playbook](docs/extraction-playbook.md#scaling) has the measured numbers.

## How it fits together

An upload goes through these steps:

1. The API hashes the photo, stores it in the bucket under its SHA-256, and records a row in `documents`. Uploading the same photo twice returns the existing document.
2. The API creates an `extraction_runs` row and queues a job with pg-boss, a job queue that lives in Postgres.
3. The worker sends the photo to the OCR service, which returns text lines with bounding boxes. The result is saved on the document, so a rerun skips OCR.
4. The worker sends the photo and the OCR text to Claude with the `Receipt` schema from `packages/schemas`. The response comes back as structured JSON.
5. The extractor matches each value to the OCR line it came from (`grounding`) and runs arithmetic checks. A failed check, or a value with no matching line, marks the run **Needs review**.
6. The worker writes the values into `receipts`. A receipt you have edited or approved is never overwritten by a background rerun. Rerunning one unapproved receipt from its review page replaces your edits with the new read.

Three tables hold the data. `documents` is the photo and its OCR. `extraction_runs` is every attempt at reading it, with the raw model output and token counts. `receipts` is the current answer per document, in typed columns that the write-off report sums.

Traces for every request, job, and Claude call go to Phoenix at <http://localhost:6006>.

## Evals

`evals/cases/` holds two kinds of case, each with a hand-labeled `expected.json`. A synthetic case has an `image.png` that `evals/scripts/make_fixtures.py` draws. A real-photo case has an `image.jpg` from Wikimedia Commons and a `source.json` with its author, license, and labeling notes. [`evals/cases/ATTRIBUTION.md`](evals/cases/ATTRIBUTION.md) lists the photos and their licenses. `just eval` runs every case through the models listed in `evals/eval.config.ts` and prints per-field accuracy, cost, and latency. Amounts, dates, and card digits are compared exactly. An LLM judge compares merchant names, categories, and line-item descriptions.

```bash
just eval                       # all cases, with OCR
just eval --no-ocr              # skip the OCR service
just eval blue_door_cafe        # one case
just eval --repeat=5            # each case five times, to see how often it passes
```

Results go to `evals/results/`, which git ignores.

## Repository layout

| Path                 | Contents                                                                    |
| -------------------- | --------------------------------------------------------------------------- |
| `apps/api`           | Hono API and pg-boss worker. One image runs either role.                    |
| `apps/web`           | Vite, React, and TanStack web app                                           |
| `apps/ocr`           | OCR service in Python, RapidOCR with PaddleOCR models                       |
| `packages/schemas`   | Zod schemas and API types shared by every package                           |
| `packages/extractor` | Claude extraction, grounding, and checks. Used by the worker and the evals. |
| `evals`              | Eval cases and harness                                                      |

## Build another extractor

[docs/extraction-playbook.md](docs/extraction-playbook.md) records the stack, the build order, and every pitfall hit while building this repo. Use it to build the same pipeline for another document type, and add to it when a fix teaches something new.

## Contributing

`main` only accepts pull requests, merged by squash. CI runs the `verify` job on every pull request, but a failing run does not block the merge.
