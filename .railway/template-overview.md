# Deploy and Host receipts on Railway

receipts turns photos of receipts into reviewed, categorized expenses with the amount you can write off. OCR reads each photo, Claude extracts the fields, and the review page shows where on the photo each value came from. You check the read against the photo, set the deductible share, and approve.

https://github.com/trevortrinh/receipts

## About Hosting receipts

The template creates the whole stack in one project. `web server` runs the API, the job worker, and the web app in one container on a public domain. `ocr worker` runs the OCR service on the private network. Postgres holds the receipts and the job queue, and the `photos` bucket holds the uploaded photos. The template sets every variable except `ANTHROPIC_API_KEY`, which you enter. The first build takes a few minutes. When `web server` is online, open its domain and drop in a receipt photo. The app has no sign-in. Anyone who has the URL can read your receipts and spend your API key, so keep the URL private or put the service behind your own access control.

## Common Use Cases

- Track business expenses through the year and total the write-offs by category at tax time
- Export approved receipts as a CSV for an accountant or a spreadsheet
- Start from the repository to build an extractor for another kind of document

## Dependencies for receipts Hosting

- PostgreSQL, for the receipts and the job queue
- A Railway storage bucket, for the uploaded photos
- An Anthropic API key

### Deployment Dependencies

- [Claude API](https://platform.claude.com/docs) reads the fields from each photo. Create a key in the [Claude Console](https://platform.claude.com/).
- [RapidOCR](https://github.com/RapidAI/RapidOCR) finds the text lines and their boxes. It runs inside `ocr worker`, so it needs no account.

## Why Deploy receipts on Railway?

Railway is a singular platform to deploy your infrastructure stack. Railway will host your infrastructure so you don't have to deal with configuration, while allowing you to vertically and horizontally scale it.

By deploying receipts on Railway, you are one step closer to supporting a complete full-stack application with minimal burden. Host your servers, databases, AI agents, and more on Railway.
