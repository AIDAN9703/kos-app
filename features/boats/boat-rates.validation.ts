import { z } from "zod";
import { RATE_UNITS, REGION_IDS } from "@/shared/domain/values";

const cents = (what: string) =>
  z
    .number({ invalid_type_error: `${what} must be a number.` })
    .int(`${what} must be whole cents.`)
    .min(0, `${what} can't be negative.`)
    .max(100_000_000, `${what} is too large.`);

/** One row of the rates editor. A guest price left null follows the owner's net (rule 3.2). */
export const rateRowSchema = z.object({
  id: z.string().uuid().optional(),
  unit: z.enum(RATE_UNITS),
  quantity: z
    .number({ invalid_type_error: "Enter a length." })
    .int("A length is a whole number.")
    .min(1, "A length is at least 1.")
    .max(1000, "That length is too long."),
  ownerNetCents: cents("The owner's net").nullable(),
  guestPriceCents: cents("The guest price").nullable(),
  label: z.string().trim().max(80, "Keep the name under 80 characters.").nullable().optional(),
  isActive: z.boolean(),
});

export const saveBoatRatesSchema = z.object({
  boatId: z.string().uuid(),
  rates: z.array(rateRowSchema).max(40, "That's more rates than a boat needs."),
});

/** "YYYY-MM-DD", a date on the boat's clock. */
const localDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date like 2027-03-31.");

const minuteOfDay = z
  .number({ invalid_type_error: "Pick a time of day." })
  .int("Pick a time of day.")
  .min(0, "Pick a time of day.")
  .max(1440, "Pick a time of day.");

/**
 * The boat form's booking settings. Every field is optional: a field left
 * out keeps its value. The insurance expiry is a local date; the door stores
 * the end of that day on the boat's clock. Checked on its own (not nested
 * under `patch`) so a failure is keyed by the field's name, as the use
 * case's own checks are.
 */
export const bookingSettingsPatchSchema = z
  .object({
    regionId: z.enum(REGION_IDS).nullable(),
    markupPercent: z
      .number({ invalid_type_error: "Enter the markup as a number." })
      .int("The markup is a whole percent.")
      .min(0, "The markup can't be negative.")
      .max(50, "The markup is at most 50%."),
    cleaningFeeCents: cents("The cleaning fee").nullable(),
    operatingStartMinute: minuteOfDay.nullable(),
    operatingEndMinute: minuteOfDay.nullable(),
    advanceNoticeHours: z
      .number({ invalid_type_error: "Enter the notice in hours." })
      .int("Advance notice is a whole number of hours.")
      .min(0, "Advance notice can't be negative.")
      .max(24 * 365, "Advance notice is at most a year (8760 hours).")
      .nullable(),
    turnaroundMinutes: z
      .number({ invalid_type_error: "Enter the turnaround in minutes." })
      .int("The turnaround is a whole number of minutes.")
      .min(0, "The turnaround can't be negative.")
      .max(1440, "The turnaround is at most a day (1440 minutes)."),
    minRentalHours: z
      .number({ invalid_type_error: "Enter the minimum in hours." })
      .int("The minimum is a whole number of hours.")
      .min(1, "The minimum is at least 1 hour.")
      .max(24 * 60, "That minimum is too long.")
      .nullable(),
    insuranceExpiry: localDateField.nullable(),
    instantBook: z.boolean(),
    active: z.boolean(),
    capacity: z
      .number({ invalid_type_error: "Enter the passenger limit as a number." })
      .int("The passenger limit is a whole number.")
      .min(1, "The passenger limit is at least 1.")
      .max(1000, "The passenger limit is at most 1000."),
    feedTokenVersion: z.number().int().min(1),
  })
  .partial();

/** The boat and its patch; the door checks the patch with bookingSettingsPatchSchema. */
export const saveBoatBookingSettingsSchema = z.object({
  boatId: z.string().uuid(),
  patch: z.record(z.unknown()),
});

export type RateRowInput = z.infer<typeof rateRowSchema>;
export type SaveBoatRatesInput = z.infer<typeof saveBoatRatesSchema>;
export type BookingSettingsPatchInput = z.infer<typeof bookingSettingsPatchSchema>;
