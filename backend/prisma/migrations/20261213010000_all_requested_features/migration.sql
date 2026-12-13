-- Strictly additive migration for all requested features (zero data loss)
ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "reviewUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "stampEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "stampTarget" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "stampRewardTitle" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsappAiEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "whatsappAiPrompt" TEXT,
  ADD COLUMN IF NOT EXISTS "qrDesign" JSONB;

ALTER TABLE "menu_items"
  ADD COLUMN IF NOT EXISTS "isDairy" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "stamps" INTEGER NOT NULL DEFAULT 0;
