#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$ROOT_DIR/scripts/docker-health.sh"
. "$ROOT_DIR/scripts/dev-tunnel-access.sh"

# Ensure .env exists
if [ ! -f ./backend/.env ]; then
  echo "▶ Creating backend/.env from .env.example..."
  cp ./backend/.env.example ./backend/.env
fi

echo "▶ Starting infrastructure (Docker)..."
docker compose up -d

# Wait for PostgreSQL health check to pass
echo "Waiting for PostgreSQL to be healthy..."
wait_healthy kaufman-bot-db

# Wait for MinIO health check to pass
echo "Waiting for MinIO to be healthy..."
wait_healthy kaufman-bot-minio

echo "▶ Running Prisma migrations..."
cd ./backend
npx prisma migrate deploy
cd ..

echo "▶ Starting dev services via PM2..."
# Снимок туннелей до старта: адрес прошлого tuna процесса показал бы несуществующий сайт.
DEV_TUNNEL_BEFORE="$(dev_tunnel_snapshot)"
npx -y pm2 start ./ecosystem.config.cjs
echo "✅ Done — dev environment is running"
echo "   Backend:  http://localhost:3000"
echo "   Frontend: http://localhost:4200"
show_dev_tunnel_access
