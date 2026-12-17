# receipts

Receipt photo app: OCR and Claude read each receipt, a person reviews it. Setup, architecture and every command: README.md.

- `just infra` starts the Docker services. `just dev` runs the API, worker and web server.
- `just test` runs unit and API tests. `just e2e` runs browser tests (needs `just infra`).
- `just check` runs lint, format check and typecheck.

- Never read or print `.env`. `.env.example` lists every setting.
- `just eval` and `just demo` call real models. Run them only when asked.
- `railway config apply` changes the live Railway project. Run it only when asked.
- `main` accepts changes only through pull requests. Never push to `main`.
