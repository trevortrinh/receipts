FROM oven/bun:1.4.5
WORKDIR /app
RUN chown bun:bun /app
USER bun

COPY --chown=bun:bun . .
RUN bun install --frozen-lockfile
RUN bun run --filter @receipts/web build

# No trace export or traces link by default: nothing listens on localhost:6006
# in a container.
# Hosted buckets want the bucket name in the host, not the path. RustFS in local
# development wants the path, which is the default outside this image.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 OTEL_EXPORTER_OTLP_ENDPOINT="" PHOENIX_URL="" S3_FORCE_PATH_STYLE=false
EXPOSE 3000
CMD ["bun", "apps/api/src/main.ts"]
