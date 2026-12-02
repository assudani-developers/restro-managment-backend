-- AlterTable
ALTER TABLE "table_requests"
ADD COLUMN IF NOT EXISTS "acceptedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "acceptedById" TEXT;
