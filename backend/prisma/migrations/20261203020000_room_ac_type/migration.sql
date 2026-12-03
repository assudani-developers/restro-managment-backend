-- AlterTable
ALTER TABLE "room_categories" ADD COLUMN "isAc" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN "isAc" BOOLEAN NOT NULL DEFAULT true;
