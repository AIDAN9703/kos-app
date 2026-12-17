import { z } from "zod";

/**
 * PATCH /api/v1/me: what the app may change about its signed-in person. The
 * same fields /profile/settings edits in place. Email (changed with codes) and
 * the photo (an upload) aren't here yet. Anything else is refused, not ignored.
 */
export const meUpdateSchema = z
  .strictObject(
    {
      firstName: z.string().trim(),
      lastName: z.string().trim(),
      phoneNumber: z.string().trim(),
      bio: z.string().trim(),
      city: z.string().trim(),
    },
    {
      error: (issue) =>
        issue.code === "unrecognized_keys"
          ? "The app can change your name, phone, city and about you."
          : undefined,
    }
  )
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change.");
