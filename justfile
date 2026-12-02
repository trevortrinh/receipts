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

# Send a span and confirm Phoenix stored it
trace-check:
    bun scripts/trace-check.ts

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

# Run the browser tests headless against their own API, database and bucket (needs `just infra`), e.g. `just e2e --headed` or `just e2e -g autosave`
[positional-arguments]
e2e *args:
    cd e2e && ./node_modules/.bin/playwright test "$@"

# Record the README's demo video and screenshots into docs/media (needs `just infra`, ffmpeg and ANTHROPIC_API_KEY)
demo:
    cd e2e && bun --no-env-file demo.ts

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

# Upload the real receipt photos committed under evals/cases, or every photo in a folder, e.g. `just upload-samples samples/receipts`
upload-samples dir="":
    #!/usr/bin/env bash
    set -euo pipefail
    if [ -n "{{dir}}" ]; then
        files=("{{dir}}"/*)
    else
        files=()
        for source in evals/cases/*/source.json; do files+=("$(dirname "$source")/image.jpg"); done
    fi
    for f in "${files[@]}"; do just upload "$f"; done

# Queue a rerun with the API's current model and prompt for every document whose receipt nobody has edited or approved (the API must be running)
rerun-all:
    curl -sf localhost:${PORT:-3000}/api/documents | jq -r '.[] | select(.receipt.editedAt == null and .receipt.reviewedAt == null) | .id' | while read -r id; do \
        printf '%s ' "$id"; \
        curl -sf -X POST localhost:${PORT:-3000}/api/documents/$id/rerun | jq -r '.status'; \
    done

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

# Apply .github/settings to a GitHub repository (default: this one)
github-settings repo=`gh repo view --json nameWithOwner -q .nameWithOwner`:
    gh api -X PATCH repos/{{repo}} --input .github/settings/repo.json --silent
    id=$(gh api repos/{{repo}}/rulesets -q '.[] | select(.name == "main") | .id'); \
    if [ -n "$id" ]; then gh api -X PUT repos/{{repo}}/rulesets/$id --input .github/settings/ruleset-main.json --silent; \
    else gh api -X POST repos/{{repo}}/rulesets --input .github/settings/ruleset-main.json --silent; fi
    @echo "Applied .github/settings to {{repo}}"

# Refresh .github/settings from the live GitHub settings
github-settings-export:
    repo=$(gh repo view --json nameWithOwner -q .nameWithOwner); \
    id=$(gh api repos/$repo/rulesets -q '.[] | select(.name == "main") | .id'); \
    gh api repos/$repo/rulesets/$id | jq '{name, target, enforcement, conditions, bypass_actors, rules}' > .github/settings/ruleset-main.json; \
    gh api repos/$repo | jq '{allow_squash_merge, allow_merge_commit, allow_rebase_merge, delete_branch_on_merge, allow_update_branch, squash_merge_commit_title, squash_merge_commit_message}' > .github/settings/repo.json
    ./node_modules/.bin/biome format --write .github/settings > /dev/null
