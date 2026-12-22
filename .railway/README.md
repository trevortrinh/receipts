# Railway template reference

`.railway/railway.ts` defines the entire Railway project: `web server`, `ocr worker`, `Postgres`, `photos`, and `phoenix`, plus public domains and variables. `ANTHROPIC_API_KEY` stays out of the file and stays on Railway.

Railway does not read `.railway/railway.ts` on deploy, and the Deploy button does not use it. Changes apply only when you run the Railway CLI.

## Variables set by the template

`web server` builds from `apps/api/Dockerfile` at the repository root. `ocr worker` builds from `apps/ocr`.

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
| `phoenix`    | `PORT`                                     | `6006`                                                 |
| `phoenix`    | `PHOENIX_SECRET`, `PHOENIX_ADMIN_SECRET`   | 64 random hex characters each, generated at deploy     |
| `phoenix`    | `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD`   | 24 random hex characters, generated at deploy          |

## Create or update the project and template

To create a fresh project and snapshot it as a template, run these commands.

```bash
railway init
railway config apply
railway templates create
```

On an existing project, run `railway config plan` to see differences before running `railway config apply`.

Railway matches services by name. To rename a service, rename it in the dashboard first and then update `.railway/railway.ts`. Renaming only in the file deletes the service and creates a new one. Service icons are not in the file. They persist in snapshots.

## Required template editor fixes

`railway templates create` drops the value of every plain-text variable. Re-enter these values in the template editor before you publish.

- On `web server`, set `RAILWAY_DOCKERFILE_PATH` to `apps/api/Dockerfile` and `PORT` to `3000`.
- On `ocr worker`, set `PORT` to `8866`.
- On `phoenix`, set `PORT` to `6006`. Without it, the health check probes the wrong port and the deploy fails.
- On `Postgres`, copy `PGDATA`, `PGPORT`, `POSTGRES_DB`, `POSTGRES_USER`, `SSL_CERT_DAYS`, and `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` from the project.
- Leave `ANTHROPIC_API_KEY` empty so each deployer is prompted for it.
- Verify that the three `phoenix` variables keep their `${{ secret(...) }}` generators. If any field is empty, set `${{ secret(64, "abcdef0123456789") }}` for `PHOENIX_SECRET` and `PHOENIX_ADMIN_SECRET`, and `${{ secret(24, "abcdef0123456789") }}` for `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD`.

Check that every service has an icon. `phoenix` runs from a plain Docker image, so Railway gives it a generic cube until you set this URL, the Arize Phoenix logo:

```text
https://raw.githubusercontent.com/Arize-ai/phoenix/bfa02b4645f3f157c5968e7b44dab11426732e4c/docs/favicon.png
```

## Publish

```bash
railway templates publish <template-code> --category "AI/ML" \
  --description "Receipt photos in, reviewed tax write-offs out." \
  --readme-file .railway/template-overview.md \
  --image https://raw.githubusercontent.com/trevortrinh/receipts/main/docs/media/blinking-sam.jpg
```

The first publish replaces the template's random code with its name, and the old link stops working. The published template is at https://railway.com/deploy/receipts.
