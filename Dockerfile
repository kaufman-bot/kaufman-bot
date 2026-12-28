# syntax=docker/dockerfile:1

# --- Stage 1: build Angular frontend into backend/client ---
FROM node:24-bookworm-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
# frontend imports the generated API SDK from ../../../../../backend/test/generated/client
COPY backend/test/generated /app/backend/test/generated
# angular.json outputs to ../backend/client relative to frontend/ => /app/backend/client
RUN npm run build

# --- Stage 2: generate Prisma client and build NestJS backend ---
FROM node:24-bookworm-slim AS backend-build
WORKDIR /app/backend
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY backend/package*.json ./
RUN npm ci --legacy-peer-deps
COPY backend/ ./
COPY --from=frontend-build /app/backend/client ./client
# prisma generate only needs a syntactically valid URL; real DATABASE_URL is provided at runtime
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" npx prisma generate \
  && npm run build

# --- Stage 3: runtime ---
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app/backend
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=backend-build /app/backend/node_modules ./node_modules
COPY --from=backend-build /app/backend/dist ./dist
COPY --from=backend-build /app/backend/client ./client
COPY --from=backend-build /app/backend/prisma ./prisma
COPY --from=backend-build /app/backend/prisma.config.ts ./prisma.config.ts
COPY --from=backend-build /app/backend/package.json ./package.json
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
