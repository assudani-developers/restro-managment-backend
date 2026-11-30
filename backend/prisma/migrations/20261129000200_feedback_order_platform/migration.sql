-- Delivery platform on orders (Swiggy/Zomato) and guest feedback.
ALTER TABLE "orders" ADD COLUMN "platform" TEXT, ADD COLUMN "platformOrderId" TEXT;
CREATE UNIQUE INDEX "orders_branchId_platform_platformOrderId_key" ON "orders"("branchId", "platform", "platformOrderId");

CREATE TABLE "feedback" (
  "id" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "rating" INTEGER NOT NULL,
  "comment" TEXT,
  "name" TEXT,
  "phone" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "feedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "feedback_rating_range" CHECK ("rating" BETWEEN 1 AND 5),
  CONSTRAINT "feedback_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "feedback_branchId_createdAt_idx" ON "feedback"("branchId", "createdAt");

-- Covers the new table in two-way server sync.
SELECT sync_install_triggers();
