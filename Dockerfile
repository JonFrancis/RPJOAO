FROM node:22-alpine AS web-build
WORKDIR /app/web
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm build

FROM node:22-alpine AS api-deps
WORKDIR /app/api
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
COPY api/package.json api/pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=api-deps /app/api/node_modules ./api/node_modules
COPY api/package.json ./api/package.json
COPY api/src ./api/src
COPY api/migrations ./api/migrations
COPY data/ ./data/
COPY --from=web-build /app/web/dist ./web/dist
RUN addgroup -S -g 10001 app && adduser -S -D -H -u 10001 -G app app && mkdir -p /app/uploads && chown -R app:app /app
USER app
WORKDIR /app/api
CMD ["node", "src/server.js"]
