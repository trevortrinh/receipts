# How to fuzz a deployed app with parallel agents

Use this playbook after the first real deploy of an app, before you share its link. Several agents attack the live deploy at once, each on one slice of the app. You check what they report, fix it, and run their scripts again. It records the run against this repo's Railway deploy on 2026-12-02: how it was set up, the mistakes in the setup, and every defect found.

The [extraction playbook](extraction-playbook.md) covers how to build the app. This one covers how to break it.

Keep it current. When a later run finds a new kind of defect, add it to [What to probe in the next product](#what-to-probe-in-the-next-product) in the same commit.

## Before you start

- **Fuzz a deploy that holds only test data.** Workers upload, edit, approve, and delete. This run used a new Railway project that nobody else had the link to.
- **Run it against the deploy, not the dev server.** Half of the findings exist only there: response headers, static file serving, the model API's size limits, the proxy's body limits, and races that need real network latency.
- **Have the tests green first.** Fuzzing finds what the tests did not think of. It is a poor way to find what a unit test would.
- **Set a spending cap.** Every upload that reaches the model costs money. Each brief in this run capped its worker's model calls.

## Split the app into slices

Give each worker one slice that it can cover without touching another worker's data. These five covered this app. The run started with four, and the API slice was split in two when its first worker was blocked.

| Slice         | What the worker attacked                                                                                                        | Tools                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| HTTP surface  | Routes, methods, headers, ids, query strings, static files, path traversal, error bodies                                        | `curl`                    |
| Upload        | File size, pixel size, type, filename, multipart framing, duplicates, the file and thumbnail routes                             | `curl`, generated images  |
| Lifecycle     | Edit, approve, rerun, and delete in every order and at the same time, bad values in every field, report totals against the data | `curl`, shell loops       |
| Read pipeline | Altered copies of known receipts: rotated, blurred, other languages, other date and number formats, bursts                      | `curl`, Python and Pillow |
| Browser       | The golden path on desktop and phone, light and dark, keyboard only, offline, slow network, two tabs, a screen reader's view    | Headless Playwright       |

For another product, keep the first three and the last as they are. Replace the read pipeline with the product's own core, the part that turns input into the thing people pay for.

## Write each brief

A worker knows only what its brief says. Each brief stands alone and has these parts.

```text
Goal        One sentence on what the user wants from the run.
Target      The deploy URL, and what the app does in three lines.
Your slice  What to attack, as a list of things to try. Say that the list is a start, not a limit.
Inputs      The exact files to use. List the paths after you have run `ls` on them.
Rules       See below.
Report      PASS, ISSUES, or BLOCKED. For each issue: severity, the command that reproduces it,
            what happened, what should have happened, and the file and line you think is at fault.
            Then a list of what you tried that held.
```

Ask for the list of what held. It tells you what was covered, and it is the part of the report you reuse as a regression list.

Use the strongest model for the workers. They need to form a theory of where the app is weak, and the best findings in this run came from a worker reading the source to choose its attack. The approval race is an example.

### Rules that go in every brief

- **One scratch folder per worker,** named in the brief. The worker saves every script and result there. These scripts are how you check the findings and how you prove the fixes.
- **Touch only documents you created.** Record their ids in `ids.txt` in the scratch folder, so cleanup is a loop over a file.
- **A cap on paid calls and on parallel requests.** This run allowed about 25 model reads per worker and 6 requests in flight, with no sustained load.
- **No edits to the repo, no reading `.env`, and no deploy CLI except to read logs.** Reading the server log lets a worker tie a 500 to its cause. Anything more lets it change what it is testing.
- **Name the gaps you already know about.** This app has no sign-in by design, and the briefs said not to report that. Otherwise every report opens with it.
- **Report only what you reproduced,** and label anything else as unconfirmed.
- **Headless browsers only.**
- **If a tool call is refused, stop and report it.** The lead does not do the refused action for the worker. The lead tells the user.

### Mistakes in this run's briefs

- **The briefs named input files that did not exist.** They said `evals/cases/taqueria_maria/image.png`, and that case only has `image.jpg`. They also called the `.jpg` cases synthetic. Those are real photos from Wikimedia Commons. Two workers uploaded five of them to the deploy before a correction arrived. Run `ls` on every input path before you send a brief, and say which files are off limits by name.
- **"Do not approve receipts" was ignored twice.** A rule that forbids a normal action on the worker's own data reads as optional. Say what the worker may do and on which documents: "approve only documents listed in your `ids.txt`".
- **One worker stopped at a refused upload** and its slice went uncovered until a fifth worker took it. Plan for a dropped worker: when one reports `BLOCKED`, start a new worker on the same slice with the cause fixed in the brief.
- **A correction sent to a running worker arrives late.** By the time the message landed, the uploads had happened. Get the brief right. Do not rely on steering.

## Check every finding yourself

A worker's report is a claim. Run each reproduction before you repeat it to anyone, and mark what you did not run. In this run every server finding reproduced.

Sort the confirmed findings by what they damage, not by how they were found:

1. Wrong stored data that looks right, such as an approved receipt with no total.
2. Work a person did that is lost without a message, such as an edit made offline.
3. Input the app accepts and can never process, such as a 9 MB photo.
4. Errors that leak internals or return 500.
5. Hardening, such as headers and limits.
6. Polish.

A finding that needs a product decision becomes an issue, not a fix. The day-first date in this run is [issue 61](https://github.com/trevortrinh/receipts/issues/61).

## Fix in parallel without collisions

- **Group the fixes by the files they touch,** one agent per group, each in its own worktree. This run used three: the API and upload routes, the read pipeline, and the web app. An agent may not edit outside its group.
- **Land shared pieces first.** Two groups needed the same date range rule, so it went in as its own small pull request before the agents started. Without it, both would have written it.
- **Tell each agent to reproduce the defect in a failing test before it changes code.**
- **Get an independent review of any change to a data rule.** The approval fix added row locks and a database constraint. A reviewer that had not seen the fix read both pull requests together.
- **Test the branches together before you merge either.** The agents shared one test database. One agent's migration added a constraint there, and the other agent's tests then failed on a branch that did not have the migration. Merged together, every test passed. Give each agent its own test database with `TEST_DATABASE_URL`, and run the merged result yourself.

### What the fix round itself broke

- **A test that drops a constraint left the shared test database without it.** The migration test ran the migration one statement at a time. After `LOCK TABLE` was added, which needs a transaction, the test failed halfway and every later run failed with it. Run a migration in a test the way the migrator does, and write schema-changing tests so that a failure restores the schema.
- **New constraint, old code.** While a deploy rolls over, the old container still serves requests against the migrated database. Here the old `PATCH` approved with an upsert, which the new constraint rejects, so approvals could return 500 for those seconds. The same happens on a rollback until the constraint is dropped. Ship the code that satisfies a constraint one deploy before the constraint when the app has users.
- **Two deploys started at once.** The forge's webhook was late, a manual deploy was triggered, and then both ran. Two processes ran the same migration at the same time. A migration that updates rows and then alters the table deadlocks in that case, so it now takes a table lock first.
- **CI was down.** GitHub Actions had an outage during the merges. The same suites ran locally on the merged result: the unit tests, the type checks, and the browser tests.

## Prove the fixes on the deploy

After the deploy finishes, run the workers' saved scripts against it again. A fix counts when the same command that showed the defect now shows the right result. Then delete every document in every `ids.txt`, and remove the worktrees.

## What this run found

Every server finding was reproduced by the lead before it was fixed. Fixes are in pull requests 58, 59, 60, and 62.

### Stored data that was wrong

| Found                                                                                             | Cause                                                            | Fix                                                                                              |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A receipt was approved with no total. `approve` raced `total: null` and lost 25 rounds out of 25. | `PATCH` checked, then wrote, with no transaction.                | One transaction that locks the document and receipt rows, and a `CHECK` constraint on the table. |
| An edit made during the first read threw the whole read away.                                     | The worker wrote only while `editedAt` was null.                 | On an edited, unapproved receipt the read fills empty fields and leaves the rest.                |
| `0000-01-01` returned 500, and a receipt dated 1026 was listed but could not be opened.           | The date was any ISO date. The year filter allowed 1900 to 2200. | One `StoredDate` type with that range, used by the API, the worker, and the web app.             |
| The report said 33.21 where the page said 33.20.                                                  | The report rounded per category, the page per receipt.           | The report rounds each receipt, then sums.                                                       |
| An amount printed as `.13` was dropped.                                                           | The stored amount needs a digit before the point.                | The worker writes `0.13`.                                                                        |
| `03/04/2019` on an AUD receipt was read month-first and marked confirmed.                         | Grounding matches digits in either order.                        | Open: [issue 61](https://github.com/trevortrinh/receipts/issues/61).                             |

### Uploads the app accepted and could not read

| Found                                                                                 | Cause                                                   | Fix                                                                                              |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Photos from 7.5 MB to 15 MB, or over 8000 px on a side, always failed.                | The model API's limits are lower than the upload limit. | The worker resizes and re-encodes a photo that is over either limit before the call.             |
| A text file named `photo.jpg` was accepted, stored as `image/jpeg`, and failed later. | The type came from the filename.                        | The type comes from the bytes, decoded in full. Anything but JPEG, PNG, WebP, or a PDF gets 415. |
| A null byte in the filename, and a broken multipart body, each returned 500.          | Neither was handled.                                    | Filenames are cleaned and cut to length. A broken body gets 400.                                 |

### Requests with no limit

| Found                                          | Cause                               | Fix                                                                               |
| ---------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------- |
| A 10 MB merchant name was stored.              | No body or field limits on `PATCH`. | A 1 MB body limit, and a maximum on every string and on the number of line items. |
| A null byte in the merchant name returned 500. | Postgres text cannot hold one.      | 400.                                                                              |
| `year=0x7E9` and `year=2e3` were accepted.     | `z.coerce.number()`.                | Four digits only.                                                                 |

### What the server said

| Found                                                                    | Cause                                                | Fix                                                                                                     |
| ------------------------------------------------------------------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A failed read showed the upstream error, with its status and request id. | The worker stored `err.message`.                     | A sentence for each kind of failure. The raw error goes to the log.                                     |
| No security headers, and no cache headers on hashed assets.              | The static route returned the file and nothing else. | A content security policy and the usual headers, `immutable` on `/assets/`, `no-cache` on `index.html`. |
| `/assets/nope.js` returned the app shell with 200.                       | Every unknown path fell back to `index.html`.        | A missing asset is a 404.                                                                               |
| `costUsd` came back as `0.0032670000000000004`.                          | Float arithmetic.                                    | Rounded to eight places.                                                                                |

### Grounding

| Found                                                               | Cause                                            | Fix                                                                                                                                     |
| ------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| A date after a full-width comma, `Jul 22，2026`, was not confirmed. | The pattern expected an ASCII comma and a space. | Text is normalized with NFKC first, and the space is optional.                                                                          |
| A merchant name in Japanese or Arabic was never confirmed.          | Tokens were split on ASCII word characters.      | Tokens split on Unicode letters and digits.                                                                                             |
| A total of `¥4,480` was never confirmed.                            | Amounts needed a decimal point.                  | A whole number counts when it sits beside its label and the value was read without a decimal. A rate, a time, or a date does not count. |

### Web app

| Found                                                                                                 | Cause                                                               | Fix                                                                                                          |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Controls sized for 44 px were 41 px on a phone. Nav links were 30 px tall and the footer icons 15 px. | `html { font-size: 15px }` shrinks every size given in rem.         | A `--spacing-tap: 44px` token in px. Buttons, inputs, and selects take it as their minimum on touch screens. |
| An edit made offline was never sent, and the message was "Failed to fetch".                           | Autosave did not retry.                                             | It saves again on the browser's `online` event, and says so in a sentence.                                   |
| An unsaved edit was lost when the tab closed.                                                         | A field saves when it loses focus, and closing a tab is not a blur. | A `beforeunload` guard while an edit is unsaved.                                                             |
| `abc` stayed in the deductible share box with no message, and 150 became 100 without a word.          | The field tidied its value in silence.                              | The field shows its error, and the saved value comes back on blur.                                           |
| A warning stayed in the list preview after the person fixed the value.                                | The preview showed the checks from the read.                        | The preview and the review page compute checks from the current values with one function.                    |
| Zod logged a content security policy violation on every page.                                         | Zod probes for `eval` with `Function("")`.                          | `z.config({ jitless: true })` runs before any schema is built.                                               |
| A receipt that does not exist was requested twice.                                                    | Queries retried every failure once.                                 | No retry on a 4xx.                                                                                           |
| With one receipt open in two tabs, the older tab kept showing its stale value.                        | Queries refetched on `visibilitychange` only.                       | They also refetch on window focus. A field being typed in is left alone.                                     |

Smaller fixes in the same pull request: long dates cut off in the list, the zoom buttons covering the top of the photo, a "Hover" hint on touch screens, a clipped focus ring on the filter chips, page headings a screen reader read as "Write-offs in", and a bare "Not Found" page.

### Left open

- **Day-first dates.** [Issue 61](https://github.com/trevortrinh/receipts/issues/61).
- **A value cleared by hand during a rerun comes back.** The worker fills empty fields on an edited receipt and cannot tell "cleared" from "never filled". The window is the few seconds a read takes. Closing it needs a record of which fields a person edited.
- **The list badge uses the read's status.** A receipt that mixes a person's edits with a later read can say `succeeded` in the list while the review page, which checks the current values, shows a warning.
- **Rows saved before the date range existed are not repaired.**
- **Whole-number amounts are confirmed only beside an English label.**
- **Low:** a wrong method returns 404 where 405 is correct, and a rerun keeps the run's first `createdAt`.

## What held

- Ids: malformed, missing, and other documents' ids all return a clean 400 or 404.
- `PATCH` validation rejects unknown fields and wrong types.
- The write-origin guard blocks writes from another origin.
- Static serving cannot be walked out of its folder with `..` or encoded slashes.
- 500 responses carry no stack trace or SQL.
- The same file uploaded twice, or ten times at once, is one document.
- Rerunning an approved receipt leaves its approved values alone.
- Delete removes the document, its runs, its receipt, and its stored file, and a second delete is a 404.
- Text round-trips unchanged: emoji, right-to-left text, and HTML are stored and shown as text. No HTML is rendered.
- Report and insights totals equal the sum of the approved receipts.
- The golden path works on desktop and phone, in light and dark.
- All 99 fields on the nine synthetic receipts were read correctly, and a burst of nine finished in 27 seconds.

## What to probe in the next product

Each line is a class of defect this run found. Check them at design time, and put them in the briefs.

- **Type comes from the bytes.** Never store or serve a type taken from the filename or the browser's `Content-Type`. Decode the file to prove it is what it claims.
- **Every limit matches the strictest stage after it.** The upload limit was 15 MB, and the model API's limit was lower, in bytes and in pixels. A file between the two was accepted and could never be read. List each downstream limit and either refuse at the door or convert.
- **A rule about stored data lives in the database.** "An approved receipt has a date and a total" was checked in the route, and two requests at once got around it. Use a constraint, and do check-then-write in one transaction with the row locked.
- **Two writers to one row need a stated rule.** Decide what happens when a person edits while the worker is still reading, and test it.
- **Every string field has a maximum length,** and the body has a maximum size. Reject null bytes, which Postgres text cannot hold.
- **Parse numbers strictly.** `Number()` and `z.coerce.number()` accept `0x7E9` and `2e3`. Dates need a range: year 0 is a valid ISO date and broke the list.
- **Round money once, in one place.** The report rounded per category and the page rounded per receipt, and they disagreed by a cent.
- **Show people a sentence, log the raw error.** An upstream error shown as-is leaks request ids and reads as nonsense.
- **A static file server needs more than the files.** Set security headers and a content security policy, cache hashed assets forever and `index.html` never, and return 404 for a missing asset, not the app shell.
- **Malformed framing is input too.** A broken multipart body and an odd filename each returned 500.
- **Autosave has four failure cases:** offline, the tab closing, two tabs, and a value the server refuses. Each needs a visible state and a retry.
- **Measure tap targets on a phone viewport.** A class that says 44 px is not proof.
- **A check shown on the page must be computed from what the page shows.** A warning that stays after the person fixed the value teaches them to ignore warnings.
- **Formats differ by country.** Day-first dates, comma decimals, full-width punctuation, and non-Latin names each broke a different stage.
