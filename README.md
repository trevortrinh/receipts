<div align="center">

<img src="apps/web/public/icon-192.png" width="72" alt="" />

# receipts

Upload receipt photos or PDFs and get back reviewed, categorized expenses with the amount you can write off.

A practice project in agentic engineering. Coding agents built it end to end, working inside a harness of evals, traces, and browser tests that checks what they ship.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/PZqu6b?referralCode=trevor)

</div>

## Demo

OCR reads each photo, Claude extracts the fields, and the review page shows where on the photo each value came from. You check the read against the photo, set the deductible share, and approve. The Write-offs page totals what you approved. The video ends in Phoenix, where each receipt left a [trace](docs/media/traces.png) with the model's input, output, and cost.

https://github.com/user-attachments/assets/d7b2c89c-532a-4066-9c5d-ad6aeee515ef

| Receipts list with a preview              | Write-offs by category                                  |
| ----------------------------------------- | ------------------------------------------------------- |
| ![Receipts list](docs/media/list.png)     | ![Write-offs page](docs/media/write-offs.png)           |
| **Insights from line items**              | **Dark mode, with four color palettes**                 |
| ![Insights page](docs/media/insights.png) | ![Review page in dark mode](docs/media/review-dark.png) |

`just demo` records the video and the screenshots again after a UI change. It starts a scratch stack with real OCR and Claude, uploads the synthetic receipts from `evals/cases/`, and drives the app with Playwright. It sends traces to the local Phoenix from `just infra` and ends there, so it needs `just infra`, `ffmpeg`, and your API key, and it costs a few cents. To end the video with another clip, such as a Railway deploy, save it as `docs/media/railway-deploy.mp4` before you run `just demo`. The recorder scales it to fit and appends it.

## What it does

- **Reads the photo twice.** OCR finds the text lines and their boxes. Claude reads the photo and the OCR text and returns typed fields.
- **Shows its work.** Each value links to the line on the photo it came from. Hover a value to light its box, or click a box to edit its value.
- **Flags what to check.** Code checks that the items add up to the subtotal and that subtotal, tax, and tip add up to the total. A receipt that fails a check waits under **Needs review**.
- **Saves as you go.** An edit saves when you leave the field. Your edits and approvals survive every rerun.
- **Counts only what you approved.** Write-offs and Insights sum approved receipts, per currency, and Write-offs exports a CSV.
- **Works from the keyboard.** `j` and `k` move through the queue, `a` approves, and `?` lists every shortcut.

## Contents

- [Deploy on Railway](#deploy-on-railway)
- [Run it locally](#run-it-locally)
- [Commands](#commands)
- [Configuration](#configuration)
- [Architecture](#architecture)
- [Evals](#evals)
- [Scaling](#scaling)
- [Tests](#tests)
- [Repository layout](#repository-layout)
- [Build another extractor](#build-another-extractor)
- [What's next](#whats-next)
- [Contributing](#contributing)

## Deploy on Railway

[Deploy on Railway](https://railway.com/deploy/PZqu6b?referralCode=trevor) creates the whole stack in one project. The only value you enter is `ANTHROPIC_API_KEY`.

![The Railway project: web server linked to ocr worker, Postgres, phoenix, and the photos bucket](docs/media/railway.png)

| Service      | What it is                                                                      |
| ------------ | ------------------------------------------------------------------------------- |
| `web server` | The API, the worker, and the built web app in one container, on a public domain |
| `ocr worker` | The OCR service, on the private network only                                    |
| `Postgres`   | Receipts, runs, and the job queue                                               |
| `photos`     | A storage bucket for the uploaded photos                                        |
| `phoenix`    | Phoenix, for traces, on a public domain behind a sign-in                        |

The first build takes a few minutes. When `web server` shows **Online**, open its domain and drop in a receipt photo.

The app has no sign-in. Anyone who has the URL can upload photos, read your receipts, and spend your API key, so keep the URL private or put the service behind your own access control.

The template sets these variables for you. `web server` builds from `apps/api/Dockerfile` at the repository root, and `ocr worker` builds from `apps/ocr`.

| Service      | Variable                                   | Value                                                  |
| ------------ | ------------------------------------------ | ------------------------------------------------------ |
| `web server` | `RAILWAY_DOCKERFILE_PATH`                  | `apps/api/Dockerfile`                                  |
| `web server` | `PORT`                                     | `3000`                                                 |
| `web server` | `DATABASE_URL`                             | `${{Postgres.DATABASE_URL}}`                           |
| `web server` | `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`    | `${{photos.ENDPOINT}}`, `REGION`, `BUCKET`             |
| `web server` | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `${{photos.ACCESS_KEY_ID}}`, `SECRET_ACCESS_KEY`       |
| `web server` | `OCR_URL`                                  | `http://${{"ocr worker".RAILWAY_PRIVATE_DOMAIN}}:8866` |
| `web server` | `WEB_ORIGIN`                               | `https://${{RAILWAY_PUBLIC_DOMAIN}}`                   |
| `web server` | `OTEL_EXPORTER_OTLP_ENDPOINT`              | `http://${{phoenix.RAILWAY_PRIVATE_DOMAIN}}:6006`      |
| `web server` | `PHOENIX_API_KEY`                          | `${{phoenix.PHOENIX_ADMIN_SECRET}}`                    |
| `web server` | `PHOENIX_URL`                              | `https://${{phoenix.RAILWAY_PUBLIC_DOMAIN}}`           |
| `ocr worker` | `PORT`                                     | `8866`                                                 |
| `phoenix`    | `PHOENIX_SECRET`, `PHOENIX_ADMIN_SECRET`   | 64 random hex characters each, made at deploy          |
| `phoenix`    | `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD`   | 24 random hex characters, made at deploy               |

Traces hold each receipt's OCR text and the fields Claude read, so Phoenix requires a sign-in. To open it, choose **Traces** in the app's top-right menu, or open the `phoenix` domain. Sign in as `admin@localhost` with the value of `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD` from the `phoenix` service's variables. Phoenix then asks you to choose a new password. `web server` sends its spans with `PHOENIX_ADMIN_SECRET` as the API key, so no key has to be made in Phoenix.

### The Railway project as code

`.railway/railway.ts` describes the whole Railway project: the three services, Postgres, the bucket, the public domains, and every variable. The template behind the Deploy button is a snapshot of a project built from this file and nothing else. `ANTHROPIC_API_KEY` is the one value kept out of the file. It stays on Railway.

Railway does not read the file when it deploys, and the Deploy button does not use it. It takes effect only when you run the Railway CLI. To build the project from nothing and make a template from it:

```bash
railway init              # create an empty project and link this folder to it
railway config apply      # create everything the file describes
railway templates create  # snapshot the project as a template
```

The snapshot needs one pass in Railway's template editor, because it drops the value of every variable written as plain text. Type these again: `RAILWAY_DOCKERFILE_PATH` (`apps/api/Dockerfile`) and `PORT` (`3000`) on `web server`, `PORT` (`8866`) on `ocr worker`, and on `Postgres` the values `PGDATA`, `PGPORT`, `POSTGRES_DB`, `POSTGRES_USER`, `SSL_CERT_DAYS`, and `RAILWAY_DEPLOYMENT_DRAINING_SECONDS`, copied from the project. Leave `ANTHROPIC_API_KEY` empty so that the person who deploys is asked for it. The three `phoenix` variables are generated, not plain text. Each should show a `${{ secret(...) }}` function in the editor. If one is empty, type `${{ secret(64, "abcdef0123456789") }}` for the two secrets and `${{ secret(24, "abcdef0123456789") }}` for the password.

On a project that already exists, `railway config plan` shows how the file differs from it, and `railway config apply` pushes the difference.

Railway matches the file to the project by name. To rename a service, rename it in the dashboard first and then change the name in the file. A new name in the file alone deletes the service and creates another. Service icons are set in the dashboard. The file does not hold them, and a template made from the project keeps them.

## Run it locally

You need [Bun](https://bun.sh), [just](https://just.systems), and Docker (OrbStack works).

1. Copy `.env.example` to `.env` and set your Anthropic API key in it:

   ```bash
   cp .env.example .env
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

4. Open <http://localhost:5173> and drop in a receipt photo or PDF. In a few seconds its status changes from **Processing** to **Ready** or **Needs review**.

On a fresh install, the empty receipts list has a **Load sample receipts** button. It adds eight sample receipts, including a software subscription, hardware, fuel and lodging, so you can see how non-food purchases are read and categorized.

To fill the app with sample data, run `just upload-samples`. It uploads the 12 openly licensed receipt photos committed under `evals/cases/`. To upload your own photos, keep them in `samples/receipts/` and run `just upload-samples samples/receipts`. Git ignores `samples/`, so private photos stay out of the repository.

## Commands

Run `just` to list every command. The common ones:

| Command                         | What it does                                                         |
| ------------------------------- | -------------------------------------------------------------------- |
| `just dev`                      | API, worker, and web dev server with reload                          |
| `just api`, `just web`          | Only the API and worker, or only the web dev server                  |
| `just infra`, `just infra-down` | Start or stop the Docker services. Data volumes are kept.            |
| `just logs ocr`                 | Follow the logs of one Docker service                                |
| `just trace-check`              | Send a span and confirm Phoenix stored it                            |
| `just upload path/to/photo.jpg` | Upload one photo to the running API                                  |
| `just rerun-all`                | Queue a new run for every receipt that nobody has edited or approved |
| `just test`                     | All test suites. Creates the `receipts_test` database first.         |
| `just e2e`                      | Browser tests, headless. `just e2e --headed` opens a window.         |
| `just check`                    | Biome lint and format check, then typecheck every package            |
| `just fmt`                      | Fix lint and formatting                                              |
| `just eval`                     | Run the eval set against the models in `evals/eval.config.ts`        |
| `just demo`                     | Record the README video and screenshots into `docs/media`            |
| `just psql`                     | Open `psql` on the app database                                      |
| `just db-generate`              | Generate a migration after you edit `apps/api/src/db/schema.ts`      |
| `just build-image`              | Build the production API image, which also serves the built web app  |

## Configuration

Every setting except the API key has a default that matches `docker-compose.yml`. Set a variable in `.env` only to change it. `.env.example` lists every one, grouped as must configure, optional, and advanced. The API and worker defaults are in `apps/api/src/config.ts`.

| Variable                                   | Default                                                | Purpose                                                                     |
| ------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                        | none                                                   | Claude API key                                                              |
| `EXTRACT_MODEL`                            | `claude-haiku-5-5`                                     | Model for extraction                                                        |
| `EXTRACT_EFFORT`                           | `low`                                                  | Effort level: `low`, `medium`, `high`, `xhigh`, or `max`                    |
| `DATABASE_URL`                             | `postgres://receipts:receipts@localhost:5432/receipts` | Postgres                                                                    |
| `S3_ENDPOINT`                              | `http://localhost:9000`                                | S3-compatible storage (RustFS locally)                                      |
| `S3_BUCKET`                                | `receipts`                                             | Bucket for uploaded photos, created on startup                              |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `receipts`, `receipts-secret`                          | Storage credentials                                                         |
| `S3_REGION`                                | `us-east-1`                                            | Storage region                                                              |
| `S3_FORCE_PATH_STYLE`                      | `true`                                                 | Put the bucket in the URL path. The production image defaults to `false`    |
| `OCR_URL`                                  | `http://localhost:8866`                                | OCR service                                                                 |
| `OTEL_EXPORTER_OTLP_ENDPOINT`              | `http://localhost:6006`                                | Phoenix, for traces. Empty exports none, as in the production image         |
| `PHOENIX_API_KEY`                          | empty                                                  | Bearer token for span exports, for a Phoenix with auth on                   |
| `PHOENIX_URL`                              | `http://localhost:6006`                                | Phoenix's UI, linked as Traces in the app. Empty hides the link             |
| `ROLE`                                     | `all`                                                  | `api`, `worker`, or `all` in one process                                    |
| `HOST`                                     | `127.0.0.1`                                            | API bind address. The production image sets `0.0.0.0`.                      |
| `PORT`                                     | `3000`                                                 | API port                                                                    |
| `WEB_ORIGIN`                               | `http://localhost:5173`                                | The one other origin allowed to send writes to the API                      |
| `WORKER_CONCURRENCY`                       | `4`                                                    | Jobs one worker process runs at once                                        |
| `FAKE_EXTRACTOR`                           | `false`                                                | Replace the Claude call with a fixed answer. OCR still runs. For load tests |
| `OCR_CONCURRENCY`                          | `2`                                                    | OCR service: photos read at once, about 500 MB each                         |
| `OCR_THREADS`                              | `4`                                                    | OCR service: onnxruntime threads per photo                                  |
| `OCR_REPLICAS`                             | `1`                                                    | Docker Compose only: OCR containers behind `ocr-lb`                         |

To try a stronger model, set `EXTRACT_MODEL=claude-opus-5-5` and `EXTRACT_EFFORT=medium`, then rerun a receipt from its review page. Each combination of model, effort, and prompt is stored as its own run, so you can compare them.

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
	api -->|"photo, keyed by SHA-256"| s3
	pg -->|"extract job"| worker
	worker -->|"run result and receipt"| pg
	worker -->|"photo"| s3
	worker -->|"POST /ocr"| lb
	lb -->|"round robin"| ocr
	worker -->|"photo and OCR text"| claude
	api -.->|"OTLP"| phoenix
	worker -.->|"OTLP"| phoenix
```

In development, the Vite server on port 5173 proxies `/api` to the API on port 3000. The production image builds the web app, and the API serves it. `just dev` runs the API and the worker in one process (`ROLE=all`). To scale them apart, run one process with `ROLE=api` and others with `ROLE=worker`.

Three tables hold the data:

- `documents` is the photo and its OCR result.
- `extraction_runs` is every attempt to read a document, with the raw model output, the grounding, the failed checks, and the token counts. A run is unique on document, model, effort, and prompt version.
- `receipts` is the current answer for each document, in typed columns. The Write-offs and Insights pages sum approved receipts only.

Traces for every request, job, and Claude call go to Phoenix at <http://localhost:6006>. Run `just trace-check` to confirm spans arrive.

### What happens to an upload

```mermaid
sequenceDiagram
	participant W as Web app
	participant A as API
	participant S as Object store
	participant P as Postgres and pg-boss
	participant K as Worker
	participant O as OCR service
	participant C as Claude API

	W->>A: POST /api/documents (photo)
	A->>A: SHA-256 of the bytes
	A->>S: put photo under a new key
	A->>P: one transaction: document, run (queued), job
	A-->>W: 201, status queued
	P->>K: extract job
	K->>P: run status = running
	K->>S: get photo
	K->>O: POST /ocr
	O-->>K: text lines with boxes
	K->>P: save OCR result on the document
	K->>C: photo, OCR text, Receipt schema
	C-->>K: structured JSON
	K->>K: grounding and checks
	K->>P: one transaction: run result and status, receipt upsert
	W->>A: GET /api/documents every 1.5 s while a run is active
```

Details that the diagram leaves out:

- **Duplicates.** A file whose hash is already stored returns the existing document with a 200, and nothing is queued.
- **PDFs.** The upload route accepts JPEG, PNG, WebP, and PDF. It renders a PDF of up to 3 pages to one JPEG, each page 2000 px on its long edge and stacked top to bottom, and stores that image, so OCR and extraction treat it like a photo. The hash is of the PDF you uploaded, so a PDF sent again is found as a duplicate before it renders. Each PDF renders in its own child process, one at a time, and the process is killed after 5 s. An encrypted, corrupt, or longer PDF, or one that takes too long to render, gets a 422. A PDF that arrives while one renders and two more wait gets a 503.
- **Deletes.** Deleting a receipt removes its rows and queues a cleanup job in one transaction, and the worker removes the photo and its thumbnails. If storage is down the delete still succeeds, and the job retries until storage answers.
- **OCR is saved and optional.** A rerun reuses the OCR result saved on the document. If the OCR service fails, the worker continues without OCR, and the run ends as `needs_review` because no value can be matched to a line.
- **Grounding and checks are plain code.** `packages/extractor` matches each value to the OCR line it came from, then runs the checks: a total and a date are present, the line items add up to the subtotal, the subtotal, tax, and tip add up to the total, and a slip that shows tip amounts has a tip.
- **Your edits win.** The worker never writes to an approved receipt, and on one you have edited it fills only the empty fields. A save in the review page sets `editedAt`, and approval sets `reviewedAt`. A rerun from the review page clears `editedAt` on an unapproved receipt, so the new read replaces your edits. An approved receipt keeps its values through every rerun.

### Run status

```mermaid
stateDiagram-v2
	[*] --> queued: upload or rerun
	queued --> running: worker takes the job
	running --> succeeded: checks pass, every value grounded
	running --> needs_review: a check failed or a value has no OCR line
	running --> failed: error that a retry cannot fix, or third failed attempt
	running --> running: other error, pg-boss retries
	running --> queued: a worker starts and finds the attempt older than 15 minutes
	succeeded --> queued: rerun
	needs_review --> queued: rerun
	failed --> queued: rerun
```

A rerun with the same model, effort, and prompt version resets that run's row. A rerun after you change one of them creates a second run, and the app shows the run that was queued last. A refusal, an answer that was cut off or malformed, and a request the API rejects all fail the run on the first attempt, because a retry would return the same answer. Other errors get two retries. A worker that starts also sends a job for every run still `queued`, which recovers runs whose job was lost.

The web app folds the run status and approval into one label: **Processing** (`queued` or `running`), **Ready** (`succeeded`), **Needs review**, **Failed**, and **Approved**.

### Review flow

```mermaid
flowchart TD
	list["Receipts list at /<br/>processing and needs review first"] -->|"click a row"| preview["Preview beside the list"]
	preview -->|"click the row again"| review["Review page at /documents/:id"]
	review -->|"edit a field, then leave it"| save["Autosave<br/>PATCH receipt, sets editedAt"]
	save --> review
	review -->|"Read again"| rerun["Rerun<br/>new read replaces unapproved edits"]
	rerun --> review
	review -->|"Approve"| gate{"Date and total present?"}
	gate -->|"no"| review
	gate -->|"yes"| approved["Approved<br/>sets reviewedAt"]
	approved -->|"Next, or j"| review
	review -->|"Skip, or j and k"| review
```

On a narrow screen there is no preview, and the first click opens the review page. The list and the review page walk the same queue, in the same order and with the same status filter. If a receipt has open issues, **Approve** asks you to confirm before it saves.

## Evals

`evals/cases/` holds 21 cases, each with a hand-labeled `expected.json`:

- 9 synthetic cases, each with an `image.png` that `evals/scripts/make_fixtures.py` draws.
- 12 real-photo cases, each with an `image.jpg` from Wikimedia Commons and a `source.json` that records the author, the license, and how the photo was labeled. [`evals/cases/ATTRIBUTION.md`](evals/cases/ATTRIBUTION.md) lists the photos and their licenses.

`just eval` runs every case through the models listed in `evals/eval.config.ts` and prints accuracy per field, cost, and latency. Code compares amounts, dates, and card digits exactly. An LLM judge compares merchant names, categories, and line-item descriptions.

```bash
just eval                       # all cases, with OCR
just eval --no-ocr              # skip the OCR service
just eval blue_door_cafe        # one case
just eval --repeat=5            # each case five times, to see how often it passes
```

Results go to `evals/results/`, which git ignores.

## Scaling

Settings set the throughput, and all of them are in the [configuration table](#configuration).

- **OCR in one container.** The service reads `OCR_CONCURRENCY` photos at once, each with `OCR_THREADS` onnxruntime threads. Keep their product at or below the container's vCPUs, and allow about 500 MB of memory per photo. The defaults, 2 photos of 4 threads, fit an 8 vCPU container.
- **More OCR containers.** Set `OCR_REPLICAS` in `.env` and run `just infra`. The replicas publish no port. The `ocr-lb` proxy owns port 8866, finds the replicas by service name, and spreads requests across them, so `OCR_URL` does not change.
- **Workers.** Each worker process runs `WORKER_CONCURRENCY` jobs at once. Run more processes with `ROLE=worker`. A job mostly waits on OCR and Claude, so job slots are cheap. To keep OCR busy, run about as many job slots across all processes as OCR photos per second times job seconds. That is about 8 slots for the default OCR settings.

To measure a change, make test photos and run the load tools:

```bash
uv run --python 3.12 --with pillow==13.0.0 --with numpy==2.5.5 scripts/bench_images.py
bun scripts/bench-ocr.ts --concurrency 4 --requests 32 --docker receipts-ocr-1
FAKE_EXTRACTOR=1 just api   # in another shell, against an empty database
bun scripts/bench-pipeline.ts
```

`bench-ocr.ts` reports photos per second, p50 and p95 latency, errors, and the CPU and memory of the containers you name. `bench-pipeline.ts` uploads every photo and times the queue until every run finishes. The [extraction playbook](docs/extraction-playbook.md#scaling) has the measured numbers.

## Tests

`just test` runs the unit and API tests. The API tests use the `receipts_test` database.

### End-to-end tests

`just e2e` runs the browser tests in `e2e/` with Playwright and headless Chromium, at a desktop size (1440×900) and a phone size (390×844). They need `just infra` running. Run `./node_modules/.bin/playwright install chromium` in `e2e/` once to download the browser.

The suite does not use your database, your bucket, or the servers on ports 3000 and 5173. It creates a scratch database and bucket, starts the API with `FAKE_EXTRACTOR=1` and a Vite server on free ports, and removes all of them at the end. OCR and traces go nowhere, so a run calls no model and costs nothing. Each test uploads its own photos from `evals/cases/`. A test fails if the page logs a console error.

Pass Playwright options through, for example `just e2e -g autosave` or `just e2e --project=phone`. Set `E2E_LOGS=1` to see the API and Vite output.

## Repository layout

| Path                 | Contents                                                                     |
| -------------------- | ---------------------------------------------------------------------------- |
| `apps/api`           | Hono API and pg-boss worker. One image runs either role.                     |
| `apps/web`           | Vite, React, and TanStack web app                                            |
| `apps/ocr`           | OCR service in Python: FastAPI, and RapidOCR with PaddleOCR models           |
| `packages/schemas`   | Zod schemas and API types shared by every package                            |
| `packages/extractor` | Claude extraction, grounding, and checks. Used by the worker and the evals.  |
| `evals`              | Eval cases and the code that runs and scores them                            |
| `e2e`                | Playwright browser tests, the stack they start, and the demo recorder        |
| `scripts`            | Load tools for the OCR service and the whole pipeline                        |
| `docs`               | The extraction and fuzzing playbooks, and the README's video and screenshots |
| `.github/settings`   | A record of the GitHub merge settings and the ruleset on `main`              |

## Build another extractor

[docs/extraction-playbook.md](docs/extraction-playbook.md) records the stack, the build order, and every pitfall hit while building this repo. Use it to build the same pipeline for another document type, and add to it when a fix teaches something new.

[docs/fuzzing-playbook.md](docs/fuzzing-playbook.md) records how parallel agents attacked the live deploy, what they found, and what to probe in the next product.

## What's next

- **An agent harness.** Extraction is one Claude call per receipt. A harness such as [Deep Agents](https://github.com/langchain-ai/deepagents) would add planning, tools, and subagents for work that needs several steps: reviewing a batch of flagged receipts and proposing a category and deductible share for each, or answering questions about a year of spending.
- **Prompt caching.** Every receipt sends the same system prompt and output schema. Measure whether caching that prefix cuts cost and latency at this prompt size, and restructure the request if it does.
- **Agent traces and evals.** Phoenix records one model call per receipt today. An agent run has many steps, so its traces and its eval cases need to score the whole run, not one call.

## Contributing

`main` accepts changes only through pull requests, merged by squash. CI runs the `verify` and `e2e` jobs on every pull request, but a failing run does not block the merge. [`.github/settings/README.md`](.github/settings/README.md) describes the settings and how to apply them.
