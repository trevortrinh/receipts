# How to build a document extraction engine

Use this playbook to build an app that turns photos or scans of one document type into reviewed, structured data. Every value links back to the place on the page it came from. It records how this repo was built for receipts and every pitfall hit along the way. Point an agent at it to build the same thing for invoices, W-2s, bank statements, or another type.

Keep it current. When a build or fix teaches something new, add it to [Pitfalls](#pitfalls) in the same commit.

## Pipeline

Each document goes through these stages:

1. **Upload.** Hash the file with SHA-256, store it in S3 under the hash, and record it. The same file uploaded twice is one document.
2. **OCR.** A small Python service returns text lines, each with a box and a confidence. Store the result on the document, so a rerun skips this stage.
3. **Extract.** Send the image and the OCR text to Claude with a JSON schema for the document type. Use structured outputs, so the response is schema-valid JSON.
4. **Ground.** Match each extracted value to the OCR line it came from. Pure code, no model.
5. **Check.** Run arithmetic and presence checks in integer cents. Pure code.
6. **Review.** A failed check, or a value with no matching line, sends the document to a human. The review screen shows the photo with a box per field, and hovering a field highlights its box.

Claude reads the image directly, so OCR is not needed for extraction itself. OCR exists for the boxes. Claude's API returns no bounding boxes, and its citations feature cannot be combined with structured outputs.

## Stack

| Layer                       | Choice                                                                       | Why                                                                         |
| --------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Runtime and package manager | Bun workspaces                                                               | One language from the API to the evals                                      |
| Lint and format             | Biome                                                                        | One tool, fast                                                              |
| Shared types                | Zod in `packages/schemas`                                                    | One schema is the API type, the DB JSON shape, and the Claude output schema |
| API                         | Hono on `Bun.serve`                                                          | Small, and tests call `app.request` with no server                          |
| Database                    | Postgres with Drizzle (`drizzle-orm/bun-sql`)                                | Migrations from the schema file                                             |
| Queue                       | pg-boss                                                                      | Jobs live in Postgres, so there is no Redis to run                          |
| Object storage              | S3 API. RustFS locally, Railway Buckets in production                        | Same code in both places                                                    |
| OCR                         | RapidOCR (PaddleOCR models on onnxruntime) in FastAPI                        | Good line boxes at a third of PaddleOCR's image size                        |
| Extraction                  | `@anthropic-ai/sdk` with `zodOutputFormat`                                   | Schema-valid output with no parsing code                                    |
| Tracing                     | OpenTelemetry to Phoenix with OpenInference attributes                       | Phoenix renders LLM spans with tokens and model                             |
| Web                         | Vite, React, TanStack Router, Query, Table, and Form, Tailwind v4, shadcn/ui |                                                                             |
| Tasks                       | `just`                                                                       | `just` lists every command                                                  |

## Data model

Three tables. Keep them this small until a feature needs more.

- `documents`. The file: hash, filename, MIME type, and the OCR result as JSON.
- `extraction_runs`. Every attempt to read a document: model, effort, prompt version, status, raw model output, grounding, failed checks, and tokens. A run is unique on document, model, effort, and prompt version, so a retry updates its row and comparing two models gives two rows.
- One typed table per document type, such as `receipts`. The current answer, one row per document, in real columns that reports can sum. A human edit sets `reviewed_at`, and the worker never overwrites a reviewed row.

Run status is a state machine: `queued`, `running`, then `succeeded`, `needs_review`, or `failed`.

## Build order

1. **Write the contracts first,** by hand, before any parallel work: the Zod schema for the document type, the OCR result type, the extractor function signatures, the API DTOs with a route list, and the Drizzle schema. Every later piece builds against these files. Commit them on a build branch.
2. **Start the infrastructure once** with Docker Compose: Postgres, RustFS, and Phoenix. Parallel workers share it. Two workers that each run `docker compose` from different checkouts collide on ports.
3. **Build four pieces in parallel,** each in its own git worktree, each writing only its own folder:
   - the extractor package with the eval harness,
   - the OCR service,
   - the API and worker, with the extractor and OCR injected so tests use fakes,
   - the web app, against a small mock API until the real one exists.
4. **Merge and integrate.** Regenerate `bun.lock` once after all merges, since workers must not commit it. Then run the whole stack on real documents. Synthetic test images pass long after real photos fail.
5. **Fix what real documents expose,** each with a regression test written to fail first.
6. **Add CI and protect `main`** before opening the first pull request.

## Model and cost

Build and test on the cheapest model, then compare stronger ones on the eval set. Measured on nine real 12 MP iPhone receipt photos with `claude-haiku-5-5` at effort `low`:

- About $0.001 per receipt.
- About 6,300 input tokens per photo. The API scales large images down, so the input cost stays flat as photo resolution grows.
- 1.5 to 3.5 seconds per extraction. OCR adds about 0.7 seconds per photo on Apple silicon with 4 onnxruntime threads.

Model, effort, and prompt version are config values, and each is part of a run's identity.

## Scaling

Scale with configuration, not code. The README lists the settings: `OCR_CONCURRENCY` and `OCR_THREADS` for the OCR service, `OCR_REPLICAS` for Docker Compose, and `WORKER_CONCURRENCY` plus the number of `ROLE=worker` processes for the queue. Measure with `scripts/bench-ocr.ts` and `scripts/bench-pipeline.ts` on photos from `scripts/bench_images.py`.

### What was measured

On an M4 Max with OrbStack giving its Linux VM 16 vCPUs. The host was shared with other work, including one unrelated process at 100% of a core. Each row is the median of 3 or 4 runs, interleaved with the other rows, with the range in brackets. The OCR runs send twice as many requests at once as the service reads, so p50 includes queueing. Client CPU stayed at 0 to 1%, every request returned 200 with text lines, and concurrent runs returned the same lines as serial runs for the same photo.

The synthetic photos are 12 MP with about 30 OCR lines each. Nine real iPhone photos average 44 lines and read 1.5 to 1.7 times slower, so expect real throughput near 60% of these numbers.

| OCR layout, synthetic photos                       | Photos/s          | p50    | CPU   | Memory | What limits it                                                                        |
| -------------------------------------------------- | ----------------- | ------ | ----- | ------ | ------------------------------------------------------------------------------------- |
| Old: 1 at a time, onnxruntime default (16 threads) | 0.99 [0.84, 1.05] | 0.8 s  | 1170% | 660 MB | 16 threads on 16 shared vCPUs wait on the slowest at every step                       |
| 1 at a time, 4 threads                             | 1.75 [1.74, 1.79] | 0.48 s | 355%  | 310 MB | One photo at a time                                                                   |
| 1 at a time, 8 threads                             | 2.45 [2.38, 2.52] | 0.35 s | 600%  | 610 MB | Threads past 4 add little                                                             |
| 2 uvicorn workers × 4 threads                      | 3.51 [1.94, 3.62] | 0.97 s | 640%  | 1.1 GB | Kernel pins each keep-alive connection to one worker, so one run in four fell to half |
| 4 uvicorn workers × 4 threads                      | 3.38 [3.11, 4.07] | 2.2 s  | 820%  | 1.7 GB | Same pinning                                                                          |
| 4 uvicorn workers × default threads                | 0.71 [0.67, 0.75] | 8.6 s  | 1450% | 2.1 GB | 64 threads on 16 vCPUs                                                                |
| **2 at once × 4 threads (new default)**            | 3.22 [2.93, 3.25] | 1.2 s  | 540%  | 940 MB | Two slots                                                                             |
| 4 at once × 4 threads                              | 4.12 [4.08, 4.29] | 1.6 s  | 770%  | 2.0 GB | The machine, see below                                                                |
| 8 at once × 1 thread                               | 4.33 [4.33, 4.33] | 2.8 s  | 580%  | 4.0 GB | Likely Python's GIL, not profiled: 8 slots keep only about 6 cores busy               |
| 16 at once × 1 thread                              | 3.76 [3.49, 3.94] | 5.8 s  | 1100% | 8.8 GB | The machine                                                                           |
| 1 replica (2 × 4) behind Caddy                     | 3.13 [3.02, 3.16] | 1.2 s  | 560%  | 1.1 GB | Same as one container: the proxy costs nothing measurable                             |
| 2 replicas (2 × 4) behind Caddy                    | 4.13 [3.69, 4.49] | 1.6 s  | 940%  | 2.8 GB | The machine                                                                           |
| 4 replicas (2 × 4) behind Caddy                    | 3.74 [3.36, 3.98] | 3.8 s  | 1340% | 5.0 GB | The machine, with 32 threads on 16 vCPUs                                              |
| 8 vCPU limit, old default                          | 0.63 [0.61, 0.65] | 2.5 s  | 790%  | 860 MB | 16 threads throttled to 8 vCPUs by the cgroup quota                                   |
| **8 vCPU limit, 2 × 4 (new default)**              | 3.17 [3.13, 3.25] | 1.2 s  | 530%  | 950 MB | Two slots                                                                             |
| 8 vCPU limit, 8 × 1                                | 4.21 [4.11, 4.22] | 2.9 s  | 580%  | 2.9 GB | Likely the GIL                                                                        |

On real photos the old default read 0.58 photos/s [0.50, 0.66] at four requests at once, and the new default read 1.84 [1.81, 1.90].

Every layout on this laptop levels off near 4 photos/s while using 8 to 13 of the 16 vCPUs. Splitting the same work across more slots, threads, processes, or containers moved CPU use, not throughput, and CPU per photo rose from 1.5 core-seconds alone to 2.9 at 16 at once. The likely cause is contention between parallel inferences for shared hardware on one host, made worse by the host's other load. This was not profiled further. Replicas on one laptop share that hardware, so the replica rows say nothing about replicas on separate hosts.

### End-to-end pipeline

`FAKE_EXTRACTOR=1`, one API process, 40 uploads, OCR at the new default unless noted. Three runs each. Every run finished 40 of 40 with OCR text. The spread across runs was under 5%.

| Workers × `WORKER_CONCURRENCY` | 40 photos | Photos/s | What limits it                                     |
| ------------------------------ | --------- | -------- | -------------------------------------------------- |
| 1 × 1                          | 79.4 s    | 0.50     | pg-boss polls every 2 s, so one job per 2 s        |
| 2 × 1                          | 40.2 s    | 1.00     | Same, two job slots                                |
| 1 × 4                          | 20.7 s    | 1.94     | Same, four job slots                               |
| 1 × 8                          | 14.1 s    | 2.84     | OCR, at 2 photos at once                           |
| 2 × 4                          | 14.0 s    | 2.86     | OCR                                                |
| 2 × 8                          | 14.2 s    | 2.82     | OCR                                                |
| 1 × 8, 2 OCR replicas          | 11.2 s    | 3.57     | The machine, as above. Two runs                    |
| 1 × 4, 2 OCR replicas          | 20.3 s    | 1.97     | Polling again, so more OCR does not help. Two runs |

A job slot runs one job, then waits until 2 seconds have passed since it fetched that job before it fetches again. A slot therefore finishes at most one job per `max(job time, 2 s)`. Real jobs take 2 to 5 seconds because Claude takes 1.5 to 3.5, so in production the poll only delays pickup of an idle queue, and the cap per worker process is about `WORKER_CONCURRENCY` divided by the job time. To keep OCR busy, run about as many job slots across all workers as OCR photos per second times job seconds. The default OCR reads about 1.8 real photos per second, so 4-second jobs need about 8 slots, such as 2 workers at the default of 4. Claude's rate limits for your API key may bind first.

### Deploying replicas

- Give each OCR container `OCR_CONCURRENCY × OCR_THREADS` at most equal to its vCPUs, and about 500 MB of memory per slot on top of a 300 MB base. Set `OCR_THREADS` explicitly in any container: onnxruntime reads the host's core count, not the container's CPU limit.
- Use 4 threads for low latency on one photo, about 0.5 s on synthetic photos. Use 1 thread and one slot per vCPU for about 30% more throughput per container, at about 3 times the latency and 3 times the memory.
- Put a proxy in front of OCR replicas, or keep one OCR container and scale it up. A Bun client does not spread requests across the addresses one DNS name returns.

## Evals

- Keep cases in the repo as `evals/cases/<name>/image.png` plus `expected.json`. Real customer documents never go in git. Use synthetic images, or real ones with consent and with location data stripped.
- Compare numbers, dates, and IDs exactly in code. Use an LLM judge only for fuzzy text such as merchant names.
- Compare an enum such as `kind` exactly, and report it as its own field. Report two numbers: whether every kind in a case matched, and the share of items whose kind matched. The second moves when one item is wrong, so it separates prompts sooner.
- Give each case an unambiguous label. A grocery receipt with `meals` as its category failed on a correct model answer of `supplies`, and the judge was right to fail it. Pick fixtures whose expected value one reasonable reader would also pick.
- Two agents running `just test` at once on one database corrupt each other, since the harness runs `truncate documents cascade`. Point each at its own database with `TEST_DATABASE_URL`.
- One pass cannot tell a fixed prompt from a lucky sample. A v1 run once read a tip slip correctly while the bug still reproduced. Run the cases you are fixing with `just eval --repeat=5` before and after the change.
- Synthetic cases saturate fast: 5 of 5 on the first run. The eval set only separates models and prompts once it includes real photos with tilt, glare, handwriting, and creases.

## Pitfalls

Each entry is something that broke during this build, with its cause and fix.

### Environment and tooling

- **The agent cannot write `.env`.** A Claude Code deny rule on `.env*` blocks it. Put a default for every non-secret setting in code, matching Docker Compose, so only the API key goes in `.env`. Document the variables in the README.
- **Published ports and `Bun.serve` listen on every interface by default.** Postgres, the object store, and the API were reachable from the local network. Bind compose ports as `127.0.0.1:host:container` and default the API `HOST` to `127.0.0.1`; set `HOST=0.0.0.0` only for deploys.
- **`COPY . .` in the API Dockerfile baked private photos into the image.** The ignore file lacked `samples` (receipt photos with GPS data) and `evals/cases`. List every local-only folder in `Dockerfile.dockerignore`, and check with `docker run --rm <image> ls /app`.
- **MinIO publishes no free images since late 2025.** Use RustFS (`rustfs/rustfs`) for local S3.
- **Phoenix rejects trace exports with 401.** Recent Phoenix images turn auth on. Set `PHOENIX_ENABLE_AUTH: "false"` for local development. The exporter fails silently otherwise.
- **`git worktree add` can be blocked by a hook.** Spawn workers with the Agent tool's worktree isolation instead. Those worktrees branch from the remote default branch, so each worker first runs `git merge --ff-only <build-branch>`.
- **The preview tool reads `launch.json` from the folder the session started in,** not from the repo. Run dev servers another way when the session started in a parent folder.
- **Bun runs workspace scripts from the package folder,** so the root `.env` does not load. `set dotenv-load` in the justfile loads it for every recipe.
- **Biome cannot parse Tailwind v4 CSS by default.** Set `css.parser.tailwindDirectives: true` in the root `biome.json`.
- **Biome formats Markdown.** It rewrites indented code blocks inside lists. Run `just fmt` before committing docs, and check the result.
- **The shadcn CLI installed an npm package named `cn`** and imported from it. Delete it and point imports at `@/lib/utils`.

### OCR

- **iPhone photos were rejected as unsupported.** Photos with an HDR gain map decode in Pillow as `MPO`, a multi-picture JPEG. Accept `MPO` wherever you accept `JPEG`. The worker continued without OCR, so the only symptom was every document landing in review.
- **Full PaddleOCR is too heavy for a container.** Its Python packages are 1.3 GB before model weights, and `paddleocr` 3.0.3 crashed on a paddlex version mismatch. RapidOCR runs the same models in 642 MB with the weights inside the wheel.
- **`rapidocr-onnxruntime` 1.4.4 needs Python below 3.13.** Pin the image to 3.12.
- **`opencv-python` pulls in 200 MB of GUI libraries.** Install `opencv-python-headless` with `--no-deps`.
- **Phone photos store rotation in EXIF.** Apply `ImageOps.exif_transpose` before OCR, or every box is in the wrong frame.
- **A plain top-to-bottom sort interleaves rows on a tilted photo.** Deskew by the median text angle before grouping lines into rows.
- **onnxruntime's default thread count is the host's core count.** In a container it ignores the CPU limit. Under an 8 vCPU quota the default started 16 threads per session and read 0.6 photos/s, against 3.2 for two photos of 4 threads. Each parallel step waits on its slowest thread, so the default is also the layout most hurt by other load on the host. Set `intra_op_num_threads` explicitly.
- **uvicorn workers balance badly behind keep-alive clients.** The kernel hands each connection to one worker for its life, and a client that reuses 4 connections can land 3 on one worker. Throughput with 2 workers swung from 1.8 to 3.6 photos/s between identical runs. Four workers read 3.4 photos/s at the median where one process with 4 slots read 4.1. Run one process and bound concurrent inferences with a semaphore. RapidOCR returned identical lines for the same photo whether run alone or 8 at a time.
- **Python's GIL caps single-threaded slots in one process.** Eight OCR slots of one thread each kept about 6 cores busy, not 8.
- **OCR splits one printed row into several lines,** one per column gap. "TOTAL" and its amount arrive as separate lines. Grounding must pair them by row, not expect one line per row.

### Grounding

All found on real receipt photos. Each has a regression test in `packages/extractor/test/`.

- **"TOTAL" matched the SUBTOTAL line.** Match labels as whole words, and prefer the last TOTAL printed.
- **A card's last four digits matched the year.** Require a card-context word on the line, such as VISA or a run of asterisks.
- **Times printed against the year,** as in `10-15-202610:34`. Allow a time right after the year in date patterns.
- **OCR reads the O in "Oct" as a zero.** Map `0` to `o` inside month words.
- **A middle dot used as the decimal point,** as in `$30·68`.
- **Terminal slips label the total "Amount".** Accept it only when the value appears on exactly one line and the label is not tip, tax, or tendered.
- **On a tilted photo the amount sits closer to the wrong label.** Estimate the tilt per page from how many labels find an amount on their row, then compare rows after removing the tilt.
- **OCR drops spaces between words,** as in `BLUE DOORCAFE`. Let a word of four or more letters match inside the line with spaces removed.
- **Accents break word matching.** Strip them with Unicode NFD normalization, so Café compares as cafe.
- **A 5.00 tip grounded to `Latte 5.00`.** Subtotal, tax, and tip fell back to the first line with the same amount. Ground them only on a labelled line, like the total.
- **The model wrote the card as `****1234`.** Grounding built a regular expression from that text, which threw and failed the run after the paid call. Match on the last four digits of the value.
- **A cropped photo has no merchant name to find.** That is a capture problem, not a grounding bug. Leave the field ungrounded.
- **A line item is a printed row, not one OCR line.** The description and its amount arrive as separate segments. Match the description by token overlap, then add the segment on the same row that carries the item's amount, and box their union. Reuse `sameRow` and the page tilt from `ground.ts`, or amounts pair with the wrong row on a tilted photo.
- **Repeated items fight over one OCR line.** Two "Sparkling Water" items match the same text. Prefer the candidate whose row carries the item's amount, mark every matched segment as used, and break ties in reading order. Items with equal amounts are interchangeable, so a test should not pin which row each gets.
- **A long description wraps onto the next row.** A single line can cover 60 percent of the item's words and still be the wrong box. Score a two-row candidate alongside the single-line ones, and let coverage and the amount decide.
- **Item grounding aligns to the run's `line_items` by index, and a human edit breaks the alignment.** The review form names a saved row `saved-<index>`. Trust a row's box only while the saved receipt and the run output agree on that index's description. Rows the user adds have no box.
- **Runs saved before item grounding existed have a null `itemGrounding`.** They show no item boxes until the document is rerun, and a reviewed receipt keeps its saved items. The column is nullable for that reason, so read it with `?? null`.

### Extraction schema and prompts

- **A new field on a JSON column's shape reaches old rows as `undefined`.** `receipts.line_items` is a JSON column, so adding `kind` needed no migration, but rows saved earlier have no `kind` key. TypeScript types say the key exists. Read it with `?? null` at the edge, and count a missing kind as unclassified in reports.
- **Rerunning a document does not backfill a reviewed receipt.** The worker never overwrites a row with `reviewed_at` set, so a rerun after a prompt change leaves reviewed receipts without the new field. The new answer sits in `extraction_runs.output`.
- **A `max_tokens` of 4096 risks cutting off a long receipt once each line item carries a kind.** A kind adds about ten tokens per item, so a fifty-line grocery trip nears the limit. This is an estimate, not a measured failure. The extractor raises `ExtractionError` on `max_tokens` rather than saving a partial list. The limit is 16000 now.
- **A prompt told to copy item text "as printed" copied the quantity prefix too,** as in `12 x 2x4 Stud 8ft`, and the count then sat in two fields. Tell the model to leave a leading count out of the description and put it in `quantity`.
- **The printed TOTAL on a restaurant slip is often the total before tip.** The slip then prints suggested tips such as `[ ] 20%: (Tip $18.80 Total $121.13)` and blank TIP and TOTAL lines, and the customer checks a box or writes the amounts by hand. Prompt v2 said to copy values as printed and to take the total from its labelled line. On a synthetic slip with the 20% box checked, Haiku at effort `low` returned the pre-tip total and a null tip in 5 of 5 runs, so the write-off was short by the tip. The sum check passed, because a null tip counts as zero. Prompt v3 defines total as the amount charged, says which marks choose a tip, and tells the model to look at the image for them, since OCR drops pen marks. It returned the tip and the charged total in 5 of 5 runs.
- **A missed tip passes every sum check.** The `tip_shown_but_missing` check fails when the tip is null and an OCR line on a tip row carries an amount, such as a suggested-tip option or a handwritten tip. A slip with an unmarked tip table fails it too and goes to review. That is deliberate: OCR cannot show whether a box was checked, and a blank customer copy can belong to a charge whose tip is on the merchant copy.
- **A prompt edit in one section moved behavior in another.** The first v3 draft changed only the tip and total rules, yet Haiku then dropped "14.2 gal" from a fuel line in 9 of 9 runs, which v2 had kept in 3 of 3. v3 now says that a measure printed in the item name stays in the description and is also the quantity. Rerun the whole eval set after a prompt change, not only the cases it targets.
- **Say "every printed line" and give a count.** A bare "list each item" lets a model stop early on a long receipt. The v2 prompt says that a receipt with fifty or more lines still lists every line. A 40-line synthetic grocery case passed 40 of 40 on Haiku at effort `low`.

### API and worker

- **pg-boss works on Bun.** Verified with pg-boss 12.40.1 on Bun 1.4.5. It brings its own `pg` driver.
- **Retries that mark the run failed become no-ops.** If a worker sets `failed` on every error, the next pg-boss retry finds a terminal run and skips it. Keep the run `running` until the final attempt.
- **Bun's fetch sends every request to the first address a DNS name returns.** Against 4 Docker replicas of one service, 200 sequential and 320 concurrent requests all reached one replica. Local Compose puts a Caddy proxy with `dynamic a` upstreams in front of OCR for this reason.
- **The extract handler reads only the first job of a batch.** Raising `batchSize` would complete the other jobs without running them. Scale a worker with `localConcurrency`.
- **A load test with the fake extractor skipped OCR.** `FAKE_EXTRACTOR=1` used to fake OCR too, which hid the slowest stage. It now fakes only the Claude call.
- **Model output can hold values the column types reject,** such as an impossible date. Clean values before they reach `numeric` and `date` columns, and store null instead.
- **A failed enqueue left uploads stuck in Queued.** The upload saved the document and the run, then sent the pg-boss job as a separate step. When the send failed, the client got a 500, and its retry matched the saved document by hash and returned 200 with no job. Insert the document, the run, and the job in one transaction: pass `db: fromDrizzle(tx, sql)` to `boss.send`. Send with `singletonKey` set to the run id on a queue with the `short` policy, so a retry, a rerun, or a requeue adds no second job while the first one waits in `created`. The policy does not dedupe against a job that is `active` or in `retry`, so a rerun or a requeue at that point gives the run two live jobs. A job takes a run only when the run is `queued` or the job already holds it (`claimedBy`), so the second job returns without calling the model. Each claim, rerun, and requeue also raises the run's `attempt` number, and an attempt writes its result or its failure only while the number is still its own. A slow attempt from before a rerun then changes nothing when it finishes. On a `standard` queue pg-boss ignores the key unless you also set `singletonSeconds`. A worker re-enqueues every run in `queued` on start, which recovers runs stranded before the fix.
- **pg-boss cannot change a queue's policy after creation,** and `createQueue` on an existing queue keeps the old policy without an error. Give the queue a new name to change its policy, and check the policy with `getQueue` at startup. Keep a worker on the old queue until it is empty: a job that was active or in retry at the rename belongs to a run marked running, which the startup requeue skips until the run goes stale.
- **The write-off report added different currencies together.** It grouped by category only, so CAD 100 and USD 100 showed as one 200.00 total formatted as USD. Group every money sum by currency as well, and never convert. `ReportDto` has one block per currency, each with its own rows and total. Receipts with no currency get their own block with `currency: null`, and the page labels it instead of formatting it as dollars.
- **Grouping by currency split `usd` from `USD`.** The worker stored the model's currency text as written, and the report and insights group by exact text. The worker now trims and upper-cases the code and stores null unless it is three letters. Migration `0002_normalize_currency` applies the same rule to rows saved earlier.
- **`12,50` was stored as 1250.00.** Removing every character but digits and the dot turned a comma decimal into a much larger amount. Read a comma only as a thousands separator before a dot decimal, as in `1,234.56`, and store null for other comma forms, more than two decimals, or more than ten integer digits. Check dates with a calendar check, since `Date.parse("2026-02-30")` rolls over to March. The worker stores only what `PATCH` accepts, so a stored value can always be saved back.
- **A rerun of an earlier model showed the wrong run.** A rerun upserts the run row for its model, effort, and prompt, which kept the row's `createdAt`, and the latest run was ordered by `createdAt`. Order by `queuedAt`, which every queue sets.
- **Saved edits were lost to the next rerun.** Only approval protected a receipt. A save now sets `editedAt`, and the worker skips a receipt with `editedAt` or `reviewedAt` set. Rerunning one document from its review page clears `editedAt` on an unapproved receipt, and `just rerun-all` skips edited and approved receipts.
- **Retries repeated failures that cannot change.** A refusal, a cut-off or malformed answer, or a 4xx rejection comes back the same, so a retry only spends another call. `ExtractionError` fails the run on the first attempt.
- **A final attempt that died mid-run stayed running forever.** Its job expired with no retry left, and the startup requeue picked up only `queued` runs. A worker now also requeues a run whose latest attempt started longer ago than the job expiry.
- **Any web page could post an upload.** A multipart POST is a CORS simple request, so the browser sends it without a preflight. The API refuses a write whose `Origin` is neither its own host nor `WEB_ORIGIN`.

### Web

- **Random ids in form defaults cause an infinite render loop.** TanStack Form treats new `defaultValues` as a change, so `crypto.randomUUID()` inside the function that builds them re-renders forever. Derive ids for saved rows from their position, and use random ids only for rows the user adds.
- **A worker told to use another port changed `vite.config.ts`.** Tell workers to pass ports on the command line, and check config diffs when merging.

- **Exiting rows never unmount with Motion's `usePresence`.** It requires you to call `safeToRemove` yourself. Use `useIsPresent` for exit-aware rendering instead.
- **Tailwind v4 gives buttons the default cursor.** Its preflight no longer sets `cursor: pointer`, so set it once in the base layer for every clickable element.
- **A zoomed photo needs the boxes inside the transformed element.** Put the image and the SVG in one stage and transform the stage, so the boxes stay aligned at every scale. `vector-effect: non-scaling-stroke` keeps their strokes thin under a CSS scale. Write the transform straight to the element during a drag, because a React state update per pointer move drops frames.
- **`focus()` fires no focus events while the browser pane lacks OS focus.** A test that calls `input.focus()` from script sees no `focusin`, so focus-driven behavior looks broken. Click the field with a real input action instead.
- **A scripted pan reads the old transform while a CSS transition runs in a hidden pane.** Read `style.transform`, which holds the target, or wait for the pane to render.

### Privacy

- **Phone photos carry GPS coordinates** of where they were taken. Keep real samples in a gitignored folder, and strip EXIF before committing any.
- **Test fixtures copied from real documents leak real data.** Write fixtures with invented values that reproduce the same failure.

## Repository hygiene

- Squash-merge only, with the PR title as the commit title. Branches are deleted on merge.
- A ruleset on `main` requires a pull request and blocks force-pushes and deletion. Nothing else is required, so a pull request can merge before CI finishes.
- CI runs a frozen install, Biome, typecheck, tests against a Postgres service container, and the web build. Evals stay out of CI because they cost money.
