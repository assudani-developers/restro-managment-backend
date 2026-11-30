import { z } from "zod";

const text = (max: number) => z.string().trim().min(3).max(max);
const place = {
  address: text(100),
  location: text(50),
  pincode: z.string().trim().regex(/^\d{6}$/, "Pincode must be 6 digits"),
};

export const einvoiceRequestSchema = z.object({
  buyer: z.object({
    gstin: z.string().trim().regex(/^\d{2}[A-Za-z0-9]{13}$/, "Enter the buyer's 15 character GSTIN"),
    legalName: text(100),
    ...place,
  }),
  seller: z.object(place),
});
export type EinvoiceRequestDto = z.infer<typeof einvoiceRequestSchema>;
