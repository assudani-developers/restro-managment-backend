-- Strictly additive migration for Multi-GST Profiles & Thermal Print Optimization
ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "multiGstEnabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "printerDarkness" TEXT NOT NULL DEFAULT 'DARK',
  ADD COLUMN IF NOT EXISTS "printerFontScale" TEXT NOT NULL DEFAULT 'NORMAL';

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "gstProfileId" TEXT,
  ADD COLUMN IF NOT EXISTS "gstinSnapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "businessNameSnapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "billingAddressSnapshot" TEXT;

ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "gstProfileId" TEXT,
  ADD COLUMN IF NOT EXISTS "gstinSnapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "businessNameSnapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "billingAddressSnapshot" TEXT;

CREATE TABLE IF NOT EXISTS "gst_profiles" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "legalName" TEXT,
  "gstin" TEXT NOT NULL,
  "address" TEXT,
  "state" TEXT,
  "stateCode" TEXT,
  "invoicePrefix" TEXT NOT NULL DEFAULT 'INV',
  "nextInvoiceSeq" INTEGER NOT NULL DEFAULT 1,
  "defaultTaxRate" DECIMAL(5,2) NOT NULL DEFAULT 5,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "gst_profiles_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "gst_profiles_restaurantId_idx" ON "gst_profiles"("restaurantId");

CREATE TABLE IF NOT EXISTS "gst_section_mappings" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "section" TEXT NOT NULL,
  "gstProfileId" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "gst_section_mappings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gst_section_mappings_restaurantId_section_key" ON "gst_section_mappings"("restaurantId", "section");
