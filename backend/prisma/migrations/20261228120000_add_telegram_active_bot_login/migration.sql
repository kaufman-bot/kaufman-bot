-- CreateEnum
CREATE TYPE "TelegramBotPluginType" AS ENUM ('CHAT', 'AUTH');

-- CreateEnum
CREATE TYPE "TelegramLoginSessionStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CONSUMED');

-- AlterTable
ALTER TABLE "telegram_bots" ADD COLUMN     "isLoginActive" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pluginType" "TelegramBotPluginType" NOT NULL DEFAULT 'CHAT';

-- CreateTable
CREATE TABLE "telegram_login_sessions" (
    "id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "status" "TelegramLoginSessionStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT,
    "apiKeyId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_login_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telegram_auth_identities" (
    "id" TEXT NOT NULL,
    "telegramUserId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_auth_identities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_login_sessions_hash_key" ON "telegram_login_sessions"("hash");

-- CreateIndex
CREATE INDEX "telegram_login_sessions_botId_idx" ON "telegram_login_sessions"("botId");

-- CreateIndex
CREATE INDEX "telegram_login_sessions_expiresAt_idx" ON "telegram_login_sessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_auth_identities_telegramUserId_key" ON "telegram_auth_identities"("telegramUserId");

-- CreateIndex
CREATE INDEX "telegram_auth_identities_userId_idx" ON "telegram_auth_identities"("userId");

-- CreateIndex
CREATE INDEX "telegram_bots_isLoginActive_idx" ON "telegram_bots"("isLoginActive");

-- AddForeignKey
ALTER TABLE "telegram_login_sessions" ADD CONSTRAINT "telegram_login_sessions_botId_fkey" FOREIGN KEY ("botId") REFERENCES "telegram_bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_login_sessions" ADD CONSTRAINT "telegram_login_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_login_sessions" ADD CONSTRAINT "telegram_login_sessions_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "api_keys"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_auth_identities" ADD CONSTRAINT "telegram_auth_identities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

