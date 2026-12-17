import * as z from "zod";
import { wrongType } from "@/shared/lib/validation/common";

/**
 * A captain's details as staff edit them (schema review 4.1): the person
 * page's Captain details rows ("Make a captain" shares the notes limit).
 * Text is trimmed and an empty value clears it. The license expiry is a
 * calendar day ("2027-03-31"); captain-license.ts turns it into the stored
 * moment.
 */

const LICENSE_TYPE_MAX = 120;
const LICENSE_NUMBER_MAX = 120;
export const CAPTAIN_NOTES_MAX = 2000;
/** A captain's own limit: the largest charter boats take about 150. */
const MAX_PASSENGERS_LIMIT = 500;
/** $100,000 a trip: past this it's a typo. */
const TRIP_COST_LIMIT_CENTS = 10_000_000;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real day, "2027-03-31", between 2000 and 2099 (anything else is a typo). */
export function isLicenseDay(value: string): boolean {
  const m = DAY.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  if (year < 2000 || year > 2099) return false;
  const at = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])));
  return at.toISOString().slice(0, 10) === value;
}

const licenseDaySchema = z
  .string()
  .trim()
  .refine(isLicenseDay, "Pick the day the license runs out.");

/** Trimmed text, at most `max` characters; empty clears it. */
const text = (max: number, what: string) =>
  z
    .string()
    .trim()
    .max(max, `${what} is too long: ${max} characters at most.`)
    .transform((v) => v || null)
    .nullable();

/** One row of Captain details at a time: only the fields sent change. */
export const captainDetailsSchema = z
  .object({
    licenseType: text(LICENSE_TYPE_MAX, "The license type"),
    licenseNumber: text(LICENSE_NUMBER_MAX, "The license number"),
    licenseExpiry: licenseDaySchema.nullable(),
    maxPassengers: z
      .number({ error: wrongType("Enter how many guests they take.") })
      .int("Enter a whole number of guests.")
      .min(1, "They take at least 1 guest.")
      .max(MAX_PASSENGERS_LIMIT, `${MAX_PASSENGERS_LIMIT} guests at most.`)
      .nullable(),
    defaultTripCostCents: z
      .number({ error: wrongType("Enter an amount, like 350.") })
      .int("Enter an amount, like 350.")
      .min(0, "The trip cost can't be negative.")
      .max(TRIP_COST_LIMIT_CENTS, "That trip cost is too large.")
      .nullable(),
    adminNotes: text(CAPTAIN_NOTES_MAX, "Notes"),
  })
  .partial()
  .strict();

export type CaptainDetailsInput = z.input<typeof captainDetailsSchema>;
export type CaptainDetailsPatch = z.output<typeof captainDetailsSchema>;
