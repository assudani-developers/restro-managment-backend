import { z } from "zod";

// The restaurant's brand name renders in the app shell's top-of-sidebar
// header (fixed-width column, next to the logo) — a name much past this
// starts wrapping/truncating there, so the settings form enforces the same
// limit the layout was built around rather than letting it overflow.
export const RESTAURANT_NAME_MAX_LENGTH = 40;

export const restaurantSettingsSchema = z.object({
  name: z.string().min(1).max(RESTAURANT_NAME_MAX_LENGTH).optional(),
  legalName: z.string().optional(),
  businessType: z.enum(["CAFE_QSR", "RESTAURANT", "CLOUD_KITCHEN", "HOTEL", "RESORT", "CHAIN"]).optional(),
  enabledModules: z.array(z.string().min(1)).optional(),
  // Shown in place of the product logo in the app shell header and on the
  // login screen once set. Square, ~256x256px+ PNG/SVG with a transparent
  // background reads best in that slot — see the settings page hint text.
  logoUrl: z.string().max(2048).optional().nullable(),
  currency: z.string().optional(),
  timezone: z.string().optional(),
  // UPI id such as "name@okbank" (VPA format per NPCI: handle@psp).
  upiVpa: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/, "Enter a valid UPI id like name@bank")
    .optional()
    .nullable(),
  upiPayeeName: z.string().trim().max(60).optional().nullable(),
  loyaltyPointValue: z.coerce.number().min(0).optional(),
  loyaltyEarnPerCurrency: z.coerce.number().int().positive().optional(),
  reviewUrl: z.string().max(1024).optional().nullable(),
  stampEnabled: z.boolean().optional(),
  stampTarget: z.coerce.number().int().min(1).max(50).optional(),
  stampRewardTitle: z.string().max(160).optional().nullable(),
  whatsappAiEnabled: z.boolean().optional(),
  whatsappAiPrompt: z.string().max(2000).optional().nullable(),
  qrDesign: z.record(z.string(), z.unknown()).optional().nullable(),
  deletePinRequired: z.boolean().optional(),
  superAdminPinEnforced: z.boolean().optional(),
  globalRoundOffEnabled: z.boolean().optional(),
  multiGstEnabled: z.boolean().optional(),
  disabledSubFeatures: z.array(z.string().min(1)).optional(),
});
export type RestaurantSettingsDto = z.infer<typeof restaurantSettingsSchema>;

import { TAX_MODES, TAX_REGIMES } from "./tax";

export const branchSettingsSchema = z.object({
  name: z.string().min(1).optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
  gstNumber: z.string().optional(),
  // Multi-region tax config — see tax.ts for the regime presets this
  // pairs with (label, default mode, CGST/SGST split).
  country: z.string().length(2).optional(),
  taxRegime: z.enum(TAX_REGIMES).optional(),
  taxMode: z.enum(TAX_MODES).optional(),
  taxLabel: z.string().max(30).optional().nullable(),
  taxId: z.string().max(50).optional().nullable(),
  // Online order / table-booking handling (false = staff accept manually).
  autoConfirmOrders: z.boolean().optional(),
  autoConfirmReservations: z.boolean().optional(),
  // Self-service kiosk: which service-mode buttons the start screen offers.
  kioskDineInEnabled: z.boolean().optional(),
  kioskTakeawayEnabled: z.boolean().optional(),
  // Thermal printer (direct ESC/POS): paper, code page and column override.
  printerPaperWidthMm: z.union([z.literal(58), z.literal(80)]).optional(),
  printerCodepage: z.enum(["CP437", "CP850", "CP858", "CP1252"]).optional(),
  printerColumns: z.number().int().min(20).max(64).nullable().optional(),
  // How the server reaches the thermal printer: USB attached to the server,
  // or a network printer (raw ESC/POS over TCP, normally port 9100).
  printerConnection: z.enum(["USB", "NETWORK"]).optional(),
  printerHost: z
    .string()
    .trim()
    .max(253)
    .regex(/^[A-Za-z0-9.-]+$/, "Use an IP address or host name")
    .nullable()
    .optional(),
  printerPort: z.number().int().min(1).max(65535).optional(),
  printerDarkness: z.enum(["NORMAL", "DARK", "EXTRA_DARK"]).optional(),
  printerFontScale: z.enum(["COMPACT", "NORMAL", "LARGE"]).optional(),
  posTaxRatePercent: z.number().min(0).max(100).nullable().optional(),
  posTaxLabel: z.string().trim().max(80).nullable().optional(),
  posRoundMode: z.enum(["UP", "DOWN", "EXACT", "NEAREST_RUPEE"]).optional(),
  roundOffEnabled: z.boolean().optional(),
  roomTaxRatePercent: z.number().min(0).max(100).nullable().optional(),
  roomTaxMode: z.enum(["EXCLUSIVE", "INCLUSIVE"]).optional(),
});
export type BranchSettingsDto = z.infer<typeof branchSettingsSchema>;
