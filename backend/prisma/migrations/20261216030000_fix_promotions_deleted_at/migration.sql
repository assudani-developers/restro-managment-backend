-- Additive fix for missing promotions.deletedAt / deletedById columns
ALTER TABLE "promotions"
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedById" TEXT;
