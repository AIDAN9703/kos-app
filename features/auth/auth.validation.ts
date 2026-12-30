import { z } from "zod";
import {
  emailSchema,
  passwordSchema,
  passwordSignInSchema,
  phoneRequiredSchema,
} from "@/shared/lib/validation/common";

/** A name at sign-up: one letter is enough (Al Wu), 50 at most (the profile's limit). */
const signUpName = (missing: string) =>
  z.string().trim().min(1, missing).max(50, "Keep it to 50 characters or fewer");

/**
 * The password sign-up (the owner invite, List your boat): a name, an email,
 * a password, and a phone only if they want to give one. A guest who gives
 * none is asked for it right after (/complete-account).
 */
export const signUpSchema = z.object({
  firstName: signUpName("Enter your first name"),
  lastName: signUpName("Enter your last name"),
  email: emailSchema,
  phoneNumber: z.union([phoneRequiredSchema, z.literal("")]).optional(),
  password: passwordSchema,
  rememberMe: z.boolean().optional(),
});

/**
 * "Complete your account" and the booking page's "Your details": the name and
 * the phone number every account must have (missingDetails). Only the ones
 * the account lacks are asked for and checked (finishMyDetails).
 */
export const accountDetailsSchema = z.object({
  firstName: signUpName("Enter your first name"),
  lastName: signUpName("Enter your last name"),
  phoneNumber: z
    .string()
    .trim()
    .refine(
      (phone) => phoneRequiredSchema.safeParse(phone).success,
      "Enter a valid phone number, like 305-555-0100."
    ),
});

export type AccountDetailsInput = Partial<z.infer<typeof accountDetailsSchema>>;

export const signInSchema = z.object({
  email: emailSchema,
  password: passwordSignInSchema,
  rememberMe: z.boolean().optional(),
});

export type SignUpData = z.infer<typeof signUpSchema>;
export type SignInData = z.infer<typeof signInSchema>;
