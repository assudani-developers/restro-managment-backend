CREATE TABLE "payment_gateways" (
    "branchId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "payment_gateways_pkey" PRIMARY KEY ("branchId")
);

CREATE TABLE "night_audits" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "snapshot" JSONB NOT NULL,
    "closedById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "night_audits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "night_audits_branchId_businessDate_key" ON "night_audits"("branchId", "businessDate");

ALTER TABLE "payment_gateways" ADD CONSTRAINT "payment_gateways_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "night_audits" ADD CONSTRAINT "night_audits_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
