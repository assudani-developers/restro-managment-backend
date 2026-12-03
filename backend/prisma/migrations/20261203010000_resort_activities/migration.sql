-- CreateTable
CREATE TABLE "resort_activities" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'SPA',
    "durationMin" INTEGER NOT NULL DEFAULT 60,
    "capacityPerSlot" INTEGER NOT NULL DEFAULT 4,
    "price" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxRatePercent" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resort_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_bookings" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "guestType" TEXT NOT NULL DEFAULT 'HOTEL_GUEST',
    "bookingId" TEXT,
    "guestName" TEXT NOT NULL,
    "guestPhone" TEXT,
    "sessionDate" DATE NOT NULL,
    "timeSlot" TEXT NOT NULL DEFAULT '10:00',
    "participants" INTEGER NOT NULL DEFAULT 1,
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paymentMethod" TEXT NOT NULL DEFAULT 'FOLIO',
    "status" TEXT NOT NULL DEFAULT 'BOOKED',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activity_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "resort_activities_branchId_category_idx" ON "resort_activities"("branchId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "activity_bookings_code_key" ON "activity_bookings"("code");

-- CreateIndex
CREATE INDEX "activity_bookings_branchId_sessionDate_idx" ON "activity_bookings"("branchId", "sessionDate");

-- CreateIndex
CREATE INDEX "activity_bookings_activityId_sessionDate_idx" ON "activity_bookings"("activityId", "sessionDate");

-- AddForeignKey
ALTER TABLE "resort_activities" ADD CONSTRAINT "resort_activities_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_bookings" ADD CONSTRAINT "activity_bookings_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_bookings" ADD CONSTRAINT "activity_bookings_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "resort_activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_bookings" ADD CONSTRAINT "activity_bookings_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
