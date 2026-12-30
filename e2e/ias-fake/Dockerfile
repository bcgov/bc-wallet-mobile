# syntax=docker/dockerfile:1
# ias-fake: NOT PRODUCTION. Build context is this package directory alone.

FROM node:24-slim AS base
RUN corepack enable
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./

FROM base AS build
RUN --mount=type=cache,target=/root/.yarn/berry/cache \
    yarn install --immutable
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN yarn build

FROM base AS prod-deps
RUN --mount=type=cache,target=/root/.yarn/berry/cache \
    yarn workspaces focus --production

FROM node:24-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
# package.json is read at runtime for /__fake/version.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./

ARG GIT_SHA=dev
ENV GIT_SHA=$GIT_SHA

LABEL org.opencontainers.image.title="ias-fake" \
      org.opencontainers.image.description="In-memory fake of the BC Services Card IAS API for mobile e2e tests. NOT PRODUCTION." \
      org.opencontainers.image.revision=$GIT_SHA

EXPOSE 3000
USER node
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/__fake/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]
