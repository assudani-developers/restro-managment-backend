CREATE TABLE "whatsapp_settings" (
  "branchId" TEXT NOT NULL,
  "phoneNumberId" TEXT NOT NULL,
  "tokenEnc" TEXT NOT NULL,
  "language" TEXT NOT NULL DEFAULT 'en',
  "sendBills" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "whatsapp_settings_pkey" PRIMARY KEY ("branchId"),
  CONSTRAINT "whatsapp_settings_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

SELECT sync_install_triggers();
