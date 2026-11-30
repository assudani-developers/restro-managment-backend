import { z } from "zod";

// Submitted by guests without an account, so every field is bounded.
export const createFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
  name: z.string().trim().max(60).optional(),
  phone: z.string().trim().regex(/^\d{8,15}$/, "Enter a valid phone number").optional(),
});
export type CreateFeedbackDto = z.infer<typeof createFeedbackSchema>;
