import { z } from "zod";
import { middayUtc } from "@/shared/domain/local-time";
import { OFFER_OPEN_TO } from "@/shared/domain/values";
import { wrongType } from "@/shared/lib/validation/common";
import { cleanOfferCode, OFFER_CODE } from "./domain/offer-rules";
import type { OfferFields } from "./offer.types";

/**
 * What the offers doors take. The ranges are the CHECKs on marketing.offer, said in the form's
 * words. The code is cleaned here, so the form can send it as it was typed.
 */

const id = z.string().guid("This link isn't valid.");

/** A real day on the calendar: "2027-02-30" isn't one. */
const day = (message: string) =>
  z
    .string({ error: wrongType(message, message) })
    .regex(/^\d{4}-\d{2}-\d{2}$/, message)
    .refine((d) => {
      const at = middayUtc(d);
      return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(d);
    }, message);

const dollars = (message: string) =>
  z
    .number({ error: wrongType(message) })
    .int(message)
    .min(1, message)
    .max(100_000_000, "Enter $1,000,000 or less.")
    .nullable();

const PERCENT = "Enter a percentage from 1 to 50.";
const DOLLARS = "Enter an amount greater than $0.";
const LIMIT = "Enter a whole number of 1 or more.";

export const offerIdSchema = z.object({ offerId: id });

export const turnOfferSchema = offerIdSchema.extend({ on: z.boolean() });

/** The offer form. Fields that don't go with the choices made are emptied, never refused. */
export const offerFieldsSchema = z
  .object({
    name: z.string().trim().min(1, "Enter an offer name.").max(80, "Use 80 characters or fewer."),
    code: z
      .string()
      .max(100, "Use 4 to 20 letters and numbers.")
      .transform(cleanOfferCode)
      .pipe(z.string().regex(OFFER_CODE, "Use 4 to 20 letters and numbers.")),
    percentBps: z
      .number({ error: wrongType(PERCENT) })
      .int(PERCENT)
      .min(100, PERCENT)
      .max(5000, PERCENT)
      .nullable(),
    amountCents: dollars(DOLLARS),
    minCharterCents: dollars(DOLLARS),
    openTo: z.enum(OFFER_OPEN_TO, { error: "Select an eligibility option." }),
    startsOn: day("Select a start date."),
    bookBy: day("Select an end date.").nullable(),
    maxUses: z
      .number({ error: wrongType(LIMIT) })
      .int(LIMIT)
      .min(1, LIMIT)
      .max(1_000_000, "Enter 1,000,000 or less.")
      .nullable(),
    showOnSite: z.boolean(),
    pickedCustomerIds: z.array(id).max(500, "Select up to 500 customers."),
  })
  .superRefine((f, ctx) => {
    const wrong = (path: keyof OfferFields, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if ((f.percentBps === null) === (f.amountCents === null)) {
      wrong(
        f.percentBps === null ? "percentBps" : "amountCents",
        "Enter a percentage or a fixed amount, not both."
      );
    }
    if (f.amountCents !== null) {
      if (f.minCharterCents === null) {
        wrong("minCharterCents", "Enter a minimum charter price.");
      } else if (f.minCharterCents <= f.amountCents) {
        wrong("minCharterCents", "The minimum charter price must be higher than the discount.");
      }
    }
    if (f.bookBy !== null && f.bookBy < f.startsOn) {
      wrong("bookBy", "The end date can't be before the start date.");
    }
    if (f.openTo === "PICKED" && f.pickedCustomerIds.length === 0) {
      wrong("pickedCustomerIds", "Select at least one customer.");
    }
  })
  .transform(
    (f): OfferFields => ({
      ...f,
      minCharterCents: f.amountCents === null ? null : f.minCharterCents,
      pickedCustomerIds: f.openTo === "PICKED" ? [...new Set(f.pickedCustomerIds)] : [],
    })
  );

/** What the form sends: the code as typed, everything else as OfferFields. */
export type OfferFormInput = z.input<typeof offerFieldsSchema>;
