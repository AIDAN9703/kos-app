import { z } from "zod";
import { boatCategoryEnum } from "@/database/schema/enums";
import { OWNER_APPROVALS, RATE_UNITS } from "@/shared/domain/values";
import { REPORT_PROBLEM_MAX } from "./owner-charter-page";
import { OWNER_BLOCK_KINDS } from "./owner-presentation";

/** What the owner portal's doors accept. */

const uuid = (what: string) => z.string().uuid(`${what} not found`);
const localDay = (message: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, message);

/** The charters list, optionally for one boat. */
export const myChartersSchema = z
  .object({ boatId: uuid("Boat").optional() })
  .strict()
  .default({});

/** Dates the owner blocks on their boat's calendar (the block sheet sends the moments). */
export const blockMyDatesSchema = z
  .object({
    boatId: uuid("Boat"),
    kind: z.enum(OWNER_BLOCK_KINDS, { errorMap: () => ({ message: "Pick what it's for" }) }),
    startsAt: z.coerce.date({ invalid_type_error: "Pick when the block starts." }),
    endsAt: z.coerce.date({ invalid_type_error: "Pick when the block ends." }),
    note: z.string().trim().max(500, "Keep the note under 500 characters.").nullable().optional(),
  })
  .refine((v) => v.endsAt.getTime() > v.startsAt.getTime(), {
    message: "A block has to end after it starts.",
    path: ["endsAt"],
  });

/** A calendar the owner connects: a Boatsetter or GetMyBoat iCal link. */
export const connectMyCalendarSchema = z.object({
  boatId: uuid("Boat"),
  name: z.string().trim().min(1, "Give the calendar a name.").max(80, "Keep the name short."),
  icalUrl: z.string().trim().min(1, "Paste the calendar's iCal link.").max(2000),
});

/** "Ask me before each booking", on or off (PORTALS 4.2). */
export const setMyBoatApprovalSchema = z.object({
  boatId: uuid("Boat"),
  ownerApproval: z.enum(OWNER_APPROVALS, { errorMap: () => ({ message: "Pick Ask me or Pre-approved." }) }),
});

const textOrNull = z
  .string()
  .trim()
  .max(5000, "Keep it under 5,000 characters.")
  .transform((v) => v || null)
  .nullable();
const countOrNull = z.number().int("Enter a whole number.").min(0).max(1000).nullable();
const shortList = z.array(z.string().trim().min(1).max(80)).max(60);

/**
 * The listing rows an owner edits (PORTALS 4.2): photos, description, specs,
 * features and insurance. The insurance end date is a day on the boat's clock.
 */
export const myListingSchema = z
  .object({
    description: textOrNull,
    category: z.enum(boatCategoryEnum.enumValues, { errorMap: () => ({ message: "Pick the type." }) }),
    lengthFt: z.number({ invalid_type_error: "Enter the length." }).int("Length is in whole feet.").min(1).max(1000),
    sleeps: countOrNull,
    bathrooms: countOrNull,
    features: shortList,
    safetyEquipment: shortList,
    mainImage: z.string().url().max(2000).nullable(),
    galleryImages: z.array(z.string().url().max(2000)).max(60),
    insuranceInfo: textOrNull,
    insuranceDocumentUrl: z.string().url("Upload the policy again.").max(2000).nullable(),
    insuranceExpiry: localDay("Enter a date like 2027-03-31.").nullable(),
  })
  .partial()
  .strict();

/** The owner's nets for some of the boat's lengths, in cents. */
export const setMyNetRatesSchema = z.object({
  boatId: uuid("Boat"),
  rates: z
    .array(
      z.object({
        unit: z.enum(RATE_UNITS),
        quantity: z.number().int().min(1, "Pick a length").max(365),
        ownerNetCents: z
          .number({ invalid_type_error: "Enter what you earn" })
          .int()
          .min(0, "Enter what you earn")
          .max(100_000_00, "Check the amount"),
      })
    )
    .min(1, "Enter at least one rate")
    .max(30),
});

/** Earnings' "Download a monthly statement": a month, "2026-10". */
export const statementMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month.");

/** "Problem with this charter? Tell KOS": what's wrong, in the owner's words. */
const problemMessage = z
  .string()
  .trim()
  .min(1, "Write what's wrong first.")
  .max(REPORT_PROBLEM_MAX, `Keep it under ${REPORT_PROBLEM_MAX} characters.`);

/** From the portal's charter page. */
export const reportProblemSchema = z.object({ tripBoatId: uuid("Charter"), message: problemMessage }).strict();

/** From the answer link (the token names the charter). */
export const reportProblemByLinkSchema = z.object({ message: problemMessage }).strict();
