import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { unstable_cache } from "next/cache";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";

/**
 * tailwind-merge told about the theme's own scales (app/globals.css), so it
 * knows `text-body` is a size, not a color, and `rounded-card` a radius.
 * Without this, cn("text-body", "text-foreground") drops one of them.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["caption", "meta", "body", "lead", "heading", "display"],
      radius: ["thumb", "control", "card", "bubble", "sheet", "panel"],
      shadow: ["overlay", "raised"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let keySeq = 0;
/** A fresh React key for a row added in the browser ("cost-3"). */
export const nextKey = (prefix: string) => `${prefix}-${keySeq++}`;

/** The text trimmed, or null when it's blank. */
export function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** A well-formed UUID? Lets a bad id in a URL mean "not found", not a database error. */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * A login's id as the database writes it: a uuid in lower case. The database
 * matches a uuid in any case, but text columns (password links), locks and
 * comparisons with the signed-in id don't, so a door that acts on a login
 * takes only this form; the app never sends another.
 */
export function isLoginId(value: string): boolean {
  return isUuid(value) && value === value.toLowerCase();
}

export async function cachedFetch<T>(
  key: string,
  fetchFn: () => Promise<T>,
  options: {
    revalidate?: number;
    tags?: string[];
  } = {}
): Promise<T> {
  return unstable_cache(fetchFn, [key], {
    revalidate: options.revalidate ?? 3600,
    tags: options.tags ?? [key],
  })();
}

/** A dollar amount (major units, not cents) in whole US dollars: "$1,200". */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Formats a phone number to E.164 format for Twilio
 * E.164 format: +[country code][phone number without leading 0]
 * Example: +12345678900
 *
 * @param phoneNumber The phone number to format
 * @returns The formatted phone number in E.164 format
 */
export function formatPhoneNumberE164(phoneNumber: string): string {
  // Remove all non-digit characters
  const digits = phoneNumber.replace(/\D/g, "");

  // Check if the number already has a country code (starts with '+')
  if (phoneNumber.startsWith("+")) {
    return "+" + digits;
  }

  // Check if the number already has a country code without the '+'
  // US numbers are typically 10 digits, if longer, assume it includes country code
  if (digits.length > 10 && digits.startsWith("1")) {
    return "+" + digits;
  }

  // For US numbers, they should be exactly 10 digits without country code
  if (digits.length === 10) {
    return "+1" + digits;
  }

  // If the number is less than 10 digits or doesn't match expected formats,
  // just add the + and the US country code as a best effort
  return "+1" + digits;
}

/**
 * Formats a phone number for UI display (not for Twilio/API).
 * US/Canada (+1) numbers render as +1 (305) 555-0142; other values are returned trimmed.
 */
export function formatPhoneNumberForDisplay(phoneNumber: string | null | undefined): string {
  if (!phoneNumber?.trim()) return "";

  const trimmed = phoneNumber.trim();
  const digits = trimmed.replace(/\D/g, "");

  const formatUsNational = (national: string) =>
    `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;

  if (digits.length === 10) {
    return formatUsNational(digits);
  }

  if (digits.length === 11 && digits.startsWith("1")) {
    return `+1 ${formatUsNational(digits.slice(1))}`;
  }

  return trimmed;
}

/**
 * "Dec 24, 2026": the day a post or a payout is dated, on the team's clock, so
 * the server (UTC) and every browser write the same one.
 * @param date The date to format
 * @returns A formatted date string
 */
export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "Not available";

  const dateObj = typeof date === "string" ? new Date(date) : date;

  return dateObj.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: TEAM_TIMEZONE,
  });
}
