set dotenv-load

default:
    @just --list

# Install dependencies
install:
    bun install

# Start Postgres, object storage, Phoenix and OCR
infra:
    docker compose up -d --build

# Stop infrastructure (data volumes are kept)
infra-down:
    docker compose down

# Follow logs for one infrastructure service, e.g. `just logs ocr`
logs service:
    docker compose logs -f {{service}}

# Run the API, worker and web dev server together
dev:
    bun run --filter '@receipts/api' --filter '@receipts/web' dev

# Run only the API and worker
api:
    cd apps/api && bun --watch src/main.ts

# Run only the web dev server
web:
    cd apps/web && bunx vite

# Run every test suite (API tests need the receipts_test database)
test: test-db
    bun test

# Lint, format check and typecheck
check:
    ./node_modules/.bin/biome check .
    bun run typecheck

# Fix lint and formatting
fmt:
    ./node_modules/.bin/biome check --write .

# Run the eval set, e.g. `just eval` or `just eval --no-ocr blue_door_cafe`
eval *args:
    cd evals && bun run.ts {{args}}

# Upload a receipt photo to the running API
upload file:
    curl -s -F file=@{{file}} localhost:${PORT:-3000}/api/documents | jq .

# Upload every photo in samples/receipts
upload-samples:
    for f in samples/receipts/*; do just upload "$f"; done

# Generate a migration after editing apps/api/src/db/schema.ts
db-generate:
    cd apps/api && bunx drizzle-kit generate

# Open psql on the app database
psql:
    docker compose exec postgres psql -U receipts receipts

# Create the API test database if it does not exist
test-db:
    @docker compose exec -T postgres psql -U receipts -tc "select 1 from pg_database where datname = 'receipts_test'" | grep -q 1 || docker compose exec -T postgres createdb -U receipts receipts_test

# Build the production API image
build-image:
    docker build -f apps/api/Dockerfile -t receipts-api .
