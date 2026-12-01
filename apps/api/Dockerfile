FROM oven/bun:1
WORKDIR /app

COPY . .
RUN bun install --frozen-lockfile
RUN bun run --filter @receipts/web build

ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["bun", "apps/api/src/main.ts"]
