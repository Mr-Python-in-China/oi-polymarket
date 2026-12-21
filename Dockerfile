# syntax=docker/dockerfile:1
FROM node:26-trixie-slim AS base
ENV COREPACK_HOME=/opt/corepack
WORKDIR /app
RUN npm install --global corepack && corepack enable
COPY package.json ./
RUN pnpm --version

FROM base AS build

RUN apt-get update \
	&& apt-get install -y --no-install-recommends ca-certificates curl postgresql-common \
	&& curl -fsSLo /etc/apt/pgdg.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
	&& echo 'deb [signed-by=/etc/apt/pgdg.asc] https://apt.postgresql.org/pub/repos/apt trixie-pgdg main' > /etc/apt/sources.list.d/pgdg.list \
	&& sed -i 's/^#create_main_cluster = true/create_main_cluster = false/' /etc/postgresql-common/createcluster.conf \
	&& apt-get update \
	&& apt-get install -y --no-install-recommends postgresql-18 \
	&& rm -rf /var/lib/apt/lists/*

COPY . .
RUN pnpm install --frozen-lockfile
RUN --network=none set -eu; \
	pg_bin=/usr/lib/postgresql/18/bin; \
	build_db="$(mktemp -d)"; \
	trap 'runuser -u postgres -- "$pg_bin/pg_ctl" -D "$build_db/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$build_db"' EXIT; \
	chown postgres:postgres "$build_db"; \
	runuser -u postgres -- "$pg_bin/initdb" -D "$build_db/data" -A trust --no-locale --encoding=UTF8; \
	runuser -u postgres -- "$pg_bin/pg_ctl" -D "$build_db/data" -o "-h 127.0.0.1 -k $build_db" -w start; \
	export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/postgres; \
	pnpm run migrate:deploy; \
	pnpm run build
RUN pnpm --filter oi-polymarket deploy --legacy --prod /deploy

FROM base

ENV NODE_ENV=production
ENV XDG_CONFIG_HOME=/etc
RUN pnpm config set --location=global verify-deps-before-run false
WORKDIR /app
COPY --from=build /app/package.json /app/pnpm-lock.yaml /app/prisma.config.ts ./
COPY --from=build /deploy/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/build ./build

EXPOSE 3000
USER node
CMD ["pnpm", "run", "start"]
