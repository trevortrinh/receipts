FROM oven/bun:1
WORKDIR /app

COPY . .
RUN bun install

# apps/web may not exist yet; the API serves apps/web/dist only when it is built.
RUN if [ -f apps/web/package.json ] && grep -q '"build"' apps/web/package.json; then \
      bun run --filter @receipts/web build; \
    fi

ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["bun", "apps/api/src/main.ts"]
