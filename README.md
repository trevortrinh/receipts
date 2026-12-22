

https://github.com/user-attachments/assets/da56299e-e3a1-41f3-b867-0f931e618923

<div align="center">

<img src="apps/web/public/icon-192.png" width="72" alt="" />

# receipts

Upload receipt photos or PDFs and get back reviewed, categorized expenses with the amount you can write off.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/PZqu6b?referralCode=trevor)

</div>

## Demo

OCR finds text lines and boxes, Claude extracts typed fields, and the review page links every value back to its box on the photo. Approved receipts total by category on **Write-offs** and leave a [trace](docs/media/traces.png) in Phoenix.

https://github.com/user-attachments/assets/d7b2c89c-532a-4066-9c5d-ad6aeee515ef

| Receipts list with a preview              | Write-offs by category                                  |
| ----------------------------------------- | ------------------------------------------------------- |
| ![Receipts list](docs/media/list.png)     | ![Write-offs page](docs/media/write-offs.png)           |
| **Insights from line items**              | **Dark mode, with four color palettes**                 |
| ![Insights page](docs/media/insights.png) | ![Review page in dark mode](docs/media/review-dark.png) |

Run `just demo` to re-record the narrated video, captions (`docs/media/demo.srt`), and screenshots (needs `just infra`, `ffmpeg`, `uv`, local Kokoro weights, and `ANTHROPIC_API_KEY`; uses `docs/media/railway-deploy.mp4` as the closing clip and writes CRF 14 soft-sub and burned-in masters to `e2e/demo-out/`).

## What it does

- **Reads the photo twice.** RapidOCR finds text lines and bounding boxes. Claude reads the photo and OCR text and returns typed JSON.
- **Shows its work.** Hover a value to highlight its box on the photo, or click a box to edit its value.
- **Flags what to check.** Code verifies that items sum to the subtotal and that subtotal, tax, and tip sum to the total. Failures wait under **Needs review**.
- **Saves as you go.** Edits save on blur. Your edits and approvals survive reruns.
- **Counts only approved receipts.** **Write-offs** and **Insights** sum approved receipts per currency, and **Write-offs** exports a CSV.
- **Works from the keyboard.** `j` and `k` move through the queue, `a` approves, and `?` lists every shortcut.

## Deploy on Railway

[Deploy on Railway](https://railway.com/deploy/PZqu6b?referralCode=trevor) creates the stack in one project. Enter `ANTHROPIC_API_KEY` when prompted.

![The Railway project: web server linked to ocr worker, Postgres, phoenix, and the photos bucket](docs/media/railway.png)

| Service      | Purpose                                                            |
| ------------ | ------------------------------------------------------------------ |
| `web server` | API, worker, and built web app in one container on a public domain |
| `ocr worker` | RapidOCR service on the private network                            |
| `Postgres`   | Receipts, runs, and the pg-boss job queue                          |
| `photos`     | Object storage bucket for uploaded images                          |
| `phoenix`    | Phoenix traces behind a sign-in                                    |

The app has no sign-in. Anyone with the URL can upload photos, read your receipts, and spend your API key. Keep the URL private or place it behind your own access control.

To inspect traces, open **Traces** in the app's top-right menu (or the `phoenix` domain) and sign in as `admin@localhost` with `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD` from the `phoenix` service variables. Phoenix then prompts for a new password.

See [`.railway/README.md`](.railway/README.md) for the full variable list and template rebuild steps.

## Run it locally

Requires [Bun](https://bun.sh), [just](https://just.systems), and Docker (OrbStack works).

1. Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`:

   ```bash
   	cp .env.example .env
   ```

2. Install dependencies and start Postgres, RustFS, Phoenix, and OCR (the first OCR build takes a few minutes):

   ```bash
   	just install
   	just infra
   ```

3. Start the API, worker, and web app:

   ```bash
   	just dev
   ```

4. Open <http://localhost:5173> and drop in a receipt photo or PDF.

On an empty list, **Load sample receipts** adds eight sample receipts. You can also run `just upload-samples` to upload the 12 Wikimedia Commons photos in `evals/cases/`, or `just upload-samples samples/receipts` for local photos (git ignores `samples/`).

## Commands

Run `just` to list every recipe. Common ones:

| Command                         | Action                                                                                                                           |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `just dev`                      | Run API, worker, and web dev server with reload                                                                                  |
| `just infra`, `just infra-down` | Start or stop Docker services (keeps volumes)                                                                                    |
| `just test`                     | Run unit and API tests (creates `receipts_test`; needs Postgres running)                                                         |
| `just e2e`                      | Run headless Playwright browser tests (needs `just infra`; run `./node_modules/.bin/playwright install chromium` in `e2e/` once) |
| `just check`                    | Run Biome lint, format check, and typecheck                                                                                      |
| `just fmt`                      | Fix lint and formatting                                                                                                          |
| `just eval`                     | Run the eval set against `evals/eval.config.ts`                                                                                  |
| `just trace-check`              | Send a test span and confirm Phoenix stores it                                                                                   |
| `just upload path/to/photo.jpg` | Upload one file to the running API                                                                                               |
| `just upload-samples [dir]`     | Upload sample photos from `evals/cases/` or `dir`                                                                                |
| `just rerun-all`                | Requeue unedited, unapproved receipts                                                                                            |
| `just build-image`              | Build the production API image                                                                                                   |

## Configuration

Every setting except `ANTHROPIC_API_KEY` has a default matching `docker-compose.yml`. See [`.env.example`](.env.example) for the complete list and [`apps/api/src/config.ts`](apps/api/src/config.ts) for API defaults.

- `ANTHROPIC_API_KEY` sets the Claude API key (required).
- `EXTRACT_MODEL` (`claude-haiku-5-5`) and `EXTRACT_EFFORT` (`low`) select the model and effort level. Each model, effort, and prompt version stores its own run, so you can try `EXTRACT_MODEL=claude-opus-5-5` with `EXTRACT_EFFORT=medium` and compare.
- `OCR_CONCURRENCY`, `OCR_THREADS`, `OCR_REPLICAS`, and `WORKER_CONCURRENCY` control throughput. See [`docs/extraction-playbook.md#scaling`](docs/extraction-playbook.md#scaling).
- In `apps/api/Dockerfile`, `HOST=0.0.0.0`, `S3_FORCE_PATH_STYLE=false`, `OTEL_EXPORTER_OTLP_ENDPOINT=""`, and `PHOENIX_URL=""` override local defaults.

## Architecture

```mermaid
flowchart LR
	browser["Web app<br/>Vite, React, TanStack"]
	subgraph bun["apps/api, one process or two (ROLE)"]
		api["API<br/>Hono on Bun.serve"]
		worker["Worker<br/>pg-boss handler"]
	end
	pg[("Postgres<br/>app tables and pg-boss jobs")]
	s3[("Object store<br/>RustFS or any S3")]
	lb["ocr-lb<br/>Caddy on port 8866"]
	ocr["ocr replicas<br/>FastAPI and RapidOCR"]
	claude["Claude API"]
	phoenix["Phoenix<br/>traces"]

	browser -->|"/api"| api
	api -->|"documents, runs, receipts, jobs"| pg
	api -->|"image, keyed by doc/&lt;uuid&gt;"| s3
	pg -->|"extract job"| worker
	worker -->|"run result and receipt"| pg
	worker -->|"image"| s3
	worker -->|"POST /ocr"| lb
	lb -->|"round robin"| ocr
	worker -->|"image and OCR text"| claude
	api -.->|"OTLP"| phoenix
	worker -.->|"OTLP"| phoenix
```

Three Postgres tables hold state: `documents` (image metadata, SHA-256 hash, OCR JSON), `extraction_runs` (per-config model output, grounding, checks, tokens), and `receipts` (current typed fields). In production, one container runs API and worker (`ROLE=all`); split them with `ROLE=api` and `ROLE=worker`.

See [`docs/architecture.md`](docs/architecture.md) for the upload sequence, PDF handling, run state machine, review flow, and edit protection rules.

## Evals and tests

`evals/cases/` contains 21 cases with hand-labeled `expected.json` files: 9 synthetic PNGs from `evals/scripts/make_fixtures.py` and 12 Wikimedia Commons photos documented in [`evals/cases/ATTRIBUTION.md`](evals/cases/ATTRIBUTION.md). Run `just eval`, `just eval --no-ocr`, `just eval blue_door_cafe`, or `just eval --repeat=5`. Results write to `evals/results/`.

`just test` runs unit and API tests against `receipts_test`. `just e2e` spins up a scratch database, bucket, fake-extractor API, and Vite server at desktop and phone sizes, calling no models and failing on console errors.

## Repository layout

| Path                 | Contents                                            |
| -------------------- | --------------------------------------------------- |
| `apps/api`           | Hono API, pg-boss worker, and production Dockerfile |
| `apps/web`           | Vite, React, and TanStack web app                   |
| `apps/ocr`           | FastAPI and RapidOCR service                        |
| `packages/schemas`   | Shared Zod schemas and API DTOs                     |
| `packages/extractor` | Claude extraction, grounding, and arithmetic checks |
| `evals`              | Eval cases, runner, and scorer                      |
| `e2e`                | Playwright browser tests and demo recorder          |
| `scripts`            | Load benchmarks and `trace-check.ts`                |
| `docs`               | Architecture details, playbooks, and README media   |
| `.railway`           | Railway project definition and template docs        |
| `.github/settings`   | GitHub merge settings and `main` ruleset record     |

## Playbooks and what's next

- [Extraction playbook](docs/extraction-playbook.md) documents the build order, stack, scaling numbers, and pitfalls for adapting this repo to another document type.
- [Fuzzing playbook](docs/fuzzing-playbook.md) documents the defects found against a live deploy.
- Next directions include an agent loop for batch review and Q&A, prompt caching for the repeated system prompt and schema, and multi-step agent traces and evals.

## Contributing

`main` accepts changes only through squash-merged pull requests. CI runs `verify` and `e2e` on every pull request and push to `main`. See [`.github/settings/README.md`](.github/settings/README.md) for the recorded repository settings.

## License

[MIT](LICENSE). The receipt photos in `evals/cases/` keep their original licenses, listed in [`evals/cases/ATTRIBUTION.md`](evals/cases/ATTRIBUTION.md).
