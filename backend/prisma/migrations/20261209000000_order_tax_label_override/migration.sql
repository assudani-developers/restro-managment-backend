-- Order.taxLabelOverride was added to schema.prisma without a migration.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "taxLabelOverride" TEXT;
