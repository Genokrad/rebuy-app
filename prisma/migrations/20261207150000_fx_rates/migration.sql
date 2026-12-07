-- CreateTable
CREATE TABLE "FxRate" (
    "day" DATE NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "rate" DECIMAL(20,8) NOT NULL,
    "provider" TEXT NOT NULL,
    "fetchedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FxRate_pkey" PRIMARY KEY ("currency","day")
);


ALTER TABLE "FxRate" ADD CONSTRAINT "FxRate_rate_check" CHECK ("rate" > 0);
