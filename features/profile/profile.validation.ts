import { z } from "zod";
import { emailSchema, phoneSchema } from "@/shared/lib/validation/common";

/** The profile's own details. */
export const profileUpdateSchema = z.object({
  firstName: z.string().min(1, "First name is required").max(50).nullable(),
  lastName: z.string().min(1, "Last name is required").max(50).nullable(),
  email: emailSchema,
  phoneNumber: phoneSchema,
  bio: z.string().max(500, "Bio must be less than 500 characters").optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  profileImage: z
    .union([
      z.string().url("Invalid URL format"),
      z.string().length(0), // Allow empty string
      z.null(), // Allow null
    ])
    .optional()
    .nullable(),
});

export type ProfileFormValues = z.infer<typeof profileUpdateSchema>;
