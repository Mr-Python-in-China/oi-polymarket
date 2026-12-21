# syntax=docker/dockerfile:1
FROM node:26-slim AS base
ENV COREPACK_HOME=/opt/corepack
WORKDIR /app
RUN npm install --global corepack && corepack enable
COPY package.json ./
RUN pnpm --version

FROM base AS build

COPY . .
RUN pnpm install --frozen-lockfile
RUN --mount=type=secret,id=database_url,env=DATABASE_URL --network=host \
	pnpm run migrate:deploy && pnpm run build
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
