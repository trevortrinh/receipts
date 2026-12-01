FROM oven/bun:1.4.5
WORKDIR /app
RUN chown bun:bun /app
USER bun

COPY --chown=bun:bun . .
RUN bun install --frozen-lockfile
RUN bun run --filter @receipts/web build

ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["bun", "apps/api/src/main.ts"]
