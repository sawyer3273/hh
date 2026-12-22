FROM node:22-bookworm-slim AS build

WORKDIR /app

# Можно переопределить зеркало реестра:
# docker compose build --build-arg NPM_REGISTRY=https://registry.npmmirror.com
ARG NPM_REGISTRY=

# build-essential и python3 нужны, если better-sqlite3 собирается из исходников
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
ENV npm_config_nodedir=/usr/local
# Кэш npm живёт в BuildKit-маунте: при обрыве сети повторная сборка не качает пакеты заново.
# Таймауты и ретраи заданы в .npmrc; реестр можно подменить через NPM_REGISTRY.
RUN --mount=type=cache,target=/root/.npm \
  set -eux; \
  if [ -n "$NPM_REGISTRY" ]; then npm config set registry "$NPM_REGISTRY"; fi; \
  npm ci --no-audit --no-fund

COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
  PORT=8000 \
  HOST=0.0.0.0 \
  DATABASE_PATH=/data/hh.db \
  MIGRATIONS_DIR=/app/server/drizzle \
  WEB_DIST_DIR=/app/web

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* \
  && ln -snf /usr/share/zoneinfo/Europe/Moscow /etc/localtime && echo Europe/Moscow > /etc/timezone

COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/packages/server/package.json ./server/package.json
COPY --from=build /app/packages/server/dist ./server/dist
COPY --from=build /app/packages/server/drizzle ./server/drizzle
COPY --from=build /app/packages/web/dist ./web

# node_modules/@hh/shared — симлинк на ../packages/shared, путь сохранён выше
RUN mkdir -p /data

EXPOSE 8000

CMD ["node", "server/dist/index.js"]
