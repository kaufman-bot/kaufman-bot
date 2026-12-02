#!/usr/bin/env bash
set -e

. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/scripts/docker-health.sh"

# Ensure .env exists
if [ ! -f ./backend/.env ]; then
  echo "▶ Creating backend/.env from .env.example..."
  cp ./backend/.env.example ./backend/.env
fi

echo "▶ Building frontend..."
cd ./frontend
npm run build
cd ..

echo "▶ Building backend..."
cd ./backend
npm run build
cd ..

echo "▶ Starting infrastructure (Docker)..."
docker compose up -d

# Wait for PostgreSQL health check to pass
echo "Waiting for PostgreSQL to be healthy..."
wait_healthy kaufman-bot-db

echo "▶ Running Prisma migrations..."
cd ./backend
npx prisma migrate deploy
cd ..

echo "▶ Starting production services via PM2..."
npx -y pm2 start ./ecosystem-prod.config.cjs
echo "✅ Done — production environment is running"
