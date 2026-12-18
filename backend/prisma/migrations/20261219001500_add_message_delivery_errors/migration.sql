-- CreateTable
CREATE TABLE "message_delivery_errors" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "error" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_delivery_errors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "message_delivery_errors_messageId_idx" ON "message_delivery_errors"("messageId");

-- AddForeignKey
ALTER TABLE "message_delivery_errors" ADD CONSTRAINT "message_delivery_errors_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

