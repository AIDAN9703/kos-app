import { z } from "zod";
import {
  passwordSchema,
  passwordSignInSchema,
  phoneRequiredSchema,
  phoneSchema,
  emailSchema,
} from "@/shared/lib/validation/common";

/** A name at sign-up: one letter is enough (Al Wu), 50 at most (the profile's limit). */
const signUpName = (missing: string) =>
  z.string().trim().min(1, missing).max(50, "Keep it to 50 characters or fewer");

/**
 * Authentication Schemas
 *
 * The password sign-up (/sign-up, the owner invite, List your boat): a name,
 * an email, a password, and a phone only if they want to give one.
 */
export const signUpSchema = z.object({
  firstName: signUpName("Enter your first name"),
  lastName: signUpName("Enter your last name"),
  email: emailSchema,
  phoneNumber: z.union([phoneRequiredSchema, z.literal("")]).optional(),
  password: passwordSchema,
  rememberMe: z.boolean().optional(),
});

export const signInSchema = z.object({
  email: emailSchema,
  password: passwordSignInSchema,
  rememberMe: z.boolean().optional(),
});

/**
 * Profile Update Schema
 */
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

// Export types for use in components
export type ProfileFormValues = z.infer<typeof profileUpdateSchema>;

export type SignUpData = z.infer<typeof signUpSchema>;
export type SignInData = z.infer<typeof signInSchema>;
