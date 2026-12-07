-- Temporary error journal (see the model's comment in schema.prisma).
CREATE TABLE "ErrorLog" (
    "id" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,
    "shop" TEXT,
    "message" TEXT NOT NULL,
    "stack" TEXT,
    "context" JSONB,

    CONSTRAINT "ErrorLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ErrorLog_occurredAt_idx" ON "ErrorLog"("occurredAt");
