# Architecture details

This page covers the upload sequence, run state machine, review flow, and persistence rules omitted from the [README](../README.md#architecture).

## Upload sequence

```mermaid
sequenceDiagram
	participant W as Web app
	participant A as API
	participant S as Object store
	participant P as Postgres and pg-boss
	participant K as Worker
	participant O as OCR service
	participant C as Claude API

	W->>A: POST /api/documents (photo or PDF)
	A->>A: SHA-256 of the uploaded bytes
	A->>S: put image under a new doc/<uuid> key
	A->>P: one transaction: document, run (queued), job
	A-->>W: 201, status queued
	P->>K: extract job
	K->>P: run status = running
	K->>S: get image
	K->>O: POST /ocr
	O-->>K: text lines with boxes
	K->>P: save OCR result on the document
	K->>C: image, OCR text, Receipt schema
	C-->>K: structured JSON
	K->>K: grounding and checks
	K->>P: one transaction: run result and status, receipt upsert
	W->>A: GET /api/documents every 1.5 s while a run is active
```

Key behaviors:

- **Duplicates.** A file whose SHA-256 hash is already stored returns the existing document with HTTP `200`, and no job is queued.
- **PDFs.** The upload route accepts JPEG, PNG, WebP, and PDF. It renders a PDF of up to 3 pages into one stacked JPEG (2000 px on each page's long edge) and stores that image, so OCR and extraction treat it like a photo. Hashing happens before rendering. Each PDF renders in its own child process with a 5 s timeout. Encrypted, corrupt, over-length, or timed-out PDFs return `422`. If one renders and two more wait, new PDFs return `503`.
- **Deletes.** Deleting a receipt removes its database rows and queues a cleanup job in one transaction. The worker removes the image and its thumbnails. If storage is down, the delete still succeeds and the cleanup job retries until storage answers.
- **OCR caching and fallback.** Reruns reuse the OCR result saved on `documents.ocr`. If the OCR service fails, the worker continues without OCR and marks the run `needs_review` because no value can match a line.
- **Grounding and checks.** Plain code in `packages/extractor` matches each value to an OCR line and checks that a total and a date exist, line items sum to the subtotal, subtotal plus tax plus tip sums to the total, and slips showing tip amounts have a tip.
- **Edit protection.** The worker never writes to an approved receipt (`reviewedAt` is set). On an edited, unapproved receipt (`editedAt` is set), the worker fills only empty fields and empty line items. A rerun from the review page clears `editedAt` on an unapproved receipt so the new read replaces your edits.

## Run status

```mermaid
stateDiagram-v2
	[*] --> queued: upload or rerun
	queued --> running: worker takes the job
	running --> succeeded: checks pass, every value grounded
	running --> needs_review: a check failed or a value has no OCR line
	running --> failed: error that a retry cannot fix, or third failed attempt
	running --> running: other error, pg-boss retries
	running --> queued: worker starts and finds attempt older than 15 minutes
	succeeded --> queued: rerun
	needs_review --> queued: rerun
	failed --> queued: rerun
```

A rerun with the same model, effort, and prompt version resets that run's row. Changing any of those three creates a second run, and the UI shows the run queued last. Refusals, truncated or malformed outputs, and rejected API requests fail on the first attempt. Other errors get two retries. On startup, a worker re-sends jobs for any run still in `queued`.

The web app maps run status and approval to one label: **Processing** (`queued` or `running`), **Ready** (`succeeded`), **Needs review**, **Failed**, and **Approved**.

## Review flow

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

On narrow screens there is no preview pane, and the first click opens the review page. The list and review page share one queue order and status filter. If a receipt has open issues, **Approve** asks for confirmation before saving.
