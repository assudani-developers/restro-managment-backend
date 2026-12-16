-- Strictly additive migration for MORIHIX HMS SaaS enterprise features
ALTER TYPE "OrderType" ADD VALUE IF NOT EXISTS 'COUNTER';

ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "deletePinRequired" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "superAdminPinEnforced" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "globalRoundOffEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "disabledSubFeatures" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "roundOffEnabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedById" TEXT;

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "roundOffAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "tokenNumber" INTEGER,
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedById" TEXT;

ALTER TABLE "rooms"
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedById" TEXT;

ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "roundOffAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "guestIdFrontUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "guestIdBackUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "guestIdPdfUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "guestIdMaskedNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "guestIdConsent" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "guestIdStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedById" TEXT;

CREATE TABLE IF NOT EXISTS "ota_integrations" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "isEnabled" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'DISCONNECTED',
  "apiKey" TEXT,
  "clientId" TEXT,
  "secretKey" TEXT,
  "propertyCode" TEXT,
  "webhookUrl" TEXT,
  "lastSyncAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ota_integrations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ota_integrations_restaurantId_provider_key" ON "ota_integrations"("restaurantId", "provider");

CREATE TABLE IF NOT EXISTS "ota_sync_logs" (
  "id" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SUCCESS',
  "message" TEXT NOT NULL,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ota_sync_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ota_sync_logs_integrationId_createdAt_idx" ON "ota_sync_logs"("integrationId", "createdAt");
CREATE INDEX IF NOT EXISTS "ota_sync_logs_restaurantId_createdAt_idx" ON "ota_sync_logs"("restaurantId", "createdAt");

CREATE TABLE IF NOT EXISTS "whatsapp_templates" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "whatsapp_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_templates_restaurantId_eventKey_key" ON "whatsapp_templates"("restaurantId", "eventKey");

CREATE TABLE IF NOT EXISTS "guest_quotations" (
  "id" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "quotationNumber" TEXT NOT NULL,
  "guestName" TEXT NOT NULL,
  "guestPhone" TEXT,
  "guestEmail" TEXT,
  "checkIn" TIMESTAMP(3),
  "checkOut" TIMESTAMP(3),
  "nights" INTEGER NOT NULL DEFAULT 1,
  "adults" INTEGER NOT NULL DEFAULT 2,
  "children" INTEGER NOT NULL DEFAULT 0,
  "items" JSONB NOT NULL DEFAULT '[]',
  "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "taxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "roundOffAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "bookingId" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "guest_quotations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "guest_quotations_branchId_quotationNumber_key" ON "guest_quotations"("branchId", "quotationNumber");
CREATE INDEX IF NOT EXISTS "guest_quotations_branchId_createdAt_idx" ON "guest_quotations"("branchId", "createdAt");
