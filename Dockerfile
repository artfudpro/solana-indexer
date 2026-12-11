# syntax=docker/dockerfile:1
# Multi-stage build: compile TypeScript + build the better-sqlite3 native
# module in the build stage, then ship only the runtime in the final image.

FROM node:24-alpine AS build
WORKDIR /app

# Native build tools for better-sqlite3 (node-gyp needs python3/make/g++).
RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps

COPY tsconfig.json ./
COPY src ./src
RUN npm run build \
    && npm prune --omit=dev --legacy-peer-deps

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -S indexer && adduser -S indexer -G indexer

COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY examples ./examples
COPY .env.example ./

# SQLite database lives here (mounted as a volume in docker-compose.yml).
RUN mkdir -p /app/data && chown -R indexer:indexer /app
USER indexer

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", "dist/index.js", "serve"]
