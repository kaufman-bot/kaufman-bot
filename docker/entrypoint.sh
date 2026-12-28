#!/bin/sh
set -eu

echo "Running database migrations..."
./node_modules/.bin/prisma migrate deploy

echo "Starting application..."
exec node dist/main.js
