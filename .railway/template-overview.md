# Deploy and Host receipts on Railway

receipts turns photos or PDFs of receipts into reviewed, categorized expenses with the amount you can write off. OCR reads each image, Claude extracts the fields, and the review page shows where on the image each value came from. You check the read against the image, set the deductible share, and approve.

https://github.com/trevortrinh/receipts

## About Hosting receipts

The template creates the whole stack in one project. `web server` runs the API, the job worker, and the web app in one container on a public domain. `ocr worker` runs the OCR service on the private network. Postgres holds the receipts and the job queue, and the `photos` bucket holds the uploaded photos. `phoenix` keeps a trace of every request, job, and Claude call. The template sets every variable except `ANTHROPIC_API_KEY`, which you enter, and generates Phoenix's secrets and admin password. The first build takes a few minutes. When `web server` is online, open its domain and drop in a receipt photo. To read the traces, choose **Traces** in the app's top-right menu and sign in as `admin@localhost` with `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD` from the `phoenix` service's variables. Phoenix then asks for a new password. The app itself has no sign-in. Anyone who has the URL can read your receipts and spend your API key, so keep the URL private or put the service behind your own access control.

## Common Use Cases

- Track business expenses through the year and total the write-offs by category at tax time
- Export approved receipts as a CSV for an accountant or a spreadsheet
- Start from the repository to build an extractor for another kind of document

## Dependencies for receipts Hosting

- PostgreSQL, for the receipts and the job queue
- A Railway storage bucket, for the uploaded photos
- [Phoenix](https://github.com/Arize-ai/phoenix), for traces
- An Anthropic API key

### Deployment Dependencies

- [Claude API](https://platform.claude.com/docs) reads the fields from each photo. Create a key in the [Claude Console](https://platform.claude.com/).
- [RapidOCR](https://github.com/RapidAI/RapidOCR) finds the text lines and their boxes. It runs inside `ocr worker`, so it needs no account.

## Why Deploy receipts on Railway?

Railway is a singular platform to deploy your infrastructure stack. Railway will host your infrastructure so you don't have to deal with configuration, while allowing you to vertically and horizontally scale it.

By deploying receipts on Railway, you are one step closer to supporting a complete full-stack application with minimal burden. Host your servers, databases, AI agents, and more on Railway.
