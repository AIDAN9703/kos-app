import * as z from "zod";
import { isMonth, middayUtc, teamToday } from "@/shared/domain/local-time";

/**
 * The message for a value of the wrong type (text where a number goes). A
 * value left out reads `missing`, or "Required" (fallback-messages.ts) when
 * that isn't given. A rule further down the chain (`.min`, `.int`) keeps its
 * own message: a plain `{ error: "..." }` would answer for those too.
 */
export const wrongType =
  (message: string, missing?: string) =>
  (issue: { code?: string; input?: unknown }) =>
    issue.code === "invalid_type" ? (issue.input === undefined ? missing : message) : undefined;

const PHONE_REGEX = /^(\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}$/;

/**
 * Password validation schema
 * 
 * Requirements:
 * - Minimum 8 characters
 * - Maximum 100 characters
 * - At least one uppercase letter
 * - At least one lowercase letter
 * - At least one number
 * - At least one special character
 * 
 * Used for: User sign-up, admin user creation, password updates
 */
export const passwordSchema = z.string()
  .min(8, "Password must be at least 8 characters")
  .max(100, "Password must be less than 100 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character");

/**
 * Simple password schema for sign-in (only checks minimum length)
 * Used when password is already validated (e.g., sign-in forms)
 */
export const passwordSignInSchema = z.string()
  .min(8, "Password must be at least 8 characters");

/**
 * Phone number validation schema
 * 
 * Accepts common formats:
 * - 555-123-4567
 * - (555) 123-4567
 * - +1-555-123-4567
 * - 5551234567
 * 
 * Used for: User profiles, contact forms, booking inquiries
 */
export const phoneSchema = z.string()
  .regex(
    PHONE_REGEX,
    "Please enter a valid phone number (e.g., 555-123-4567)"
  )
  .optional()
  .nullable();

/**
 * Required phone number schema (for forms where phone is mandatory)
 */
export const phoneRequiredSchema = z.string()
  .regex(
    PHONE_REGEX,
    "Please enter a valid phone number (e.g., 555-123-4567)"
  )
  .min(10, "Phone number must be at least 10 characters");

/**
 * Email validation schema
 * 
 * Uses Zod's built-in email validation (RFC 5322 compliant)
 * No need for custom regex - Zod's validation is sufficient
 * 
 * Used for: User accounts, contact forms, booking inquiries
 */
export const emailSchema = z.string()
  .email("Please enter a valid email address");

/** A first or last name: required, up to 60 characters. */
export const nameSchema = z.string().trim().min(1, "Required").max(60);

/** Optional text up to `max` characters; blank is null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

/** A month from a form or a link, "YYYY-MM". */
export const monthSchema = z.string().refine(isMonth, "Pick a month");

/** A calendar day staff typed, "YYYY-MM-DD", not one still to come on the team's clock. */
export const pastDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date")
  // A day that doesn't exist (Feb 30) rolls over in Date, so it must come back as typed.
  .refine((v) => {
    const at = middayUtc(v);
    return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === v;
  }, "Pick the date")
  .refine((v) => v <= teamToday(new Date()), "That day hasn't happened yet");

/**
 * A region's id as it comes in from a form, a link or the API: its shape only ("miami",
 * "dominican-republic"). Regions are rows staff add, so whether there is one by that id is the
 * server's to check (assertRegionTakesNew, or the picker's own list).
 */
export const regionIdSchema = z
  .string()
  .max(60, "Pick a region.")
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Pick a region.");
