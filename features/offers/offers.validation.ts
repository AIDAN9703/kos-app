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

const id = z.string().guid("That id isn't valid.");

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
    .max(100_000_000, "That's too much.")
    .nullable();

const PERCENT = "Between 1% and 50%.";
const LIMIT = "A whole number, 1 or more.";

export const offerIdSchema = z.object({ offerId: id });

export const turnOfferSchema = offerIdSchema.extend({ on: z.boolean() });

/** The offer form. Fields that don't go with the choices made are emptied, never refused. */
export const offerFieldsSchema = z
  .object({
    name: z.string().trim().min(1, "Give it a name.").max(80, "Keep it under 80 letters."),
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
    amountCents: dollars("Enter an amount over $0."),
    minCharterCents: dollars("Enter an amount over $0."),
    openTo: z.enum(OFFER_OPEN_TO, { error: "Pick who can use it." }),
    startsOn: day("Pick the first day."),
    bookBy: day("Pick the last day.").nullable(),
    maxUses: z
      .number({ error: wrongType(LIMIT) })
      .int(LIMIT)
      .min(1, LIMIT)
      .max(1_000_000, "That's too many.")
      .nullable(),
    showOnSite: z.boolean(),
    pickedCustomerIds: z.array(id).max(500, "Pick up to 500 guests."),
  })
  .superRefine((f, ctx) => {
    const wrong = (path: keyof OfferFields, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if ((f.percentBps === null) === (f.amountCents === null)) {
      wrong(
        f.percentBps === null ? "percentBps" : "amountCents",
        "Choose a percent or an amount, not both."
      );
    }
    if (f.amountCents !== null) {
      if (f.minCharterCents === null) {
        wrong("minCharterCents", "An amount off needs a minimum charter.");
      } else if (f.minCharterCents <= f.amountCents) {
        wrong("minCharterCents", "The minimum has to be more than the amount off.");
      }
    }
    if (f.bookBy !== null && f.bookBy < f.startsOn) {
      wrong("bookBy", "Book by can't be before the first day.");
    }
    if (f.openTo === "PICKED" && f.pickedCustomerIds.length === 0) {
      wrong("pickedCustomerIds", "Pick at least one guest.");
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
