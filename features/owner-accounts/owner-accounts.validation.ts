import { z } from "zod";
import { OWNER_APPROVALS } from "@/shared/domain/values";
import { formatPhoneNumberE164 } from "@/shared/lib/utils/general-utils";
import { OWNER_APPROVAL_REQUIRED } from "@/features/boats/domain/owner-approval";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

export const ownerRoleSchema = z.enum(["OWNER", "MANAGER"]);
export const payoutMethodSchema = z.enum(["STRIPE", "ZELLE"]);

/**
 * The email or US phone number someone's Zelle uses, tidied (an email
 * lowercased, a phone as +1XXXXXXXXXX). Empty means none.
 */
export const zelleContactSchema = z
  .string()
  .trim()
  .max(200)
  .transform((v, ctx) => {
    if (!v) return null;
    if (v.includes("@")) {
      if (!z.string().email().safeParse(v).success) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Check the email" });
        return z.NEVER;
      }
      return v.toLowerCase();
    }
    const digits = v.replace(/\D/g, "");
    if (digits.length !== 10 && !(digits.length === 11 && digits.startsWith("1"))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter the email or US phone your Zelle uses",
      });
      return z.NEVER;
    }
    return formatPhoneNumberE164(v);
  })
  .nullable()
  .optional();

/** An owner as an admin sets it up or edits it. */
export const ownerAccountSchema = z.object({
  name: z.string().trim().min(2, "Give the owner a name").max(120),
  kind: z.enum(["INDIVIDUAL", "BUSINESS"]),
  contactEmail: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "Check the email")
    .transform((v) => v || null)
    .nullable()
    .optional(),
  contactPhone: optionalText(40),
  zelleContact: zelleContactSchema,
  adminNotes: optionalText(2000),
});

/**
 * The New owner sheet: who they are, with their Zelle optional (how they're
 * paid can wait), and whether the invite goes out now (it needs the email).
 */
export const newOwnerSchema = ownerAccountSchema.extend({
  invite: z.boolean().default(false),
});

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter their email"),
  role: ownerRoleSchema,
});

/**
 * Boats moving to another owner (rule 11.8). A sale moves the boats' upcoming
 * trips; past ones stay with the old owner. A correction (the boats were
 * filed under the wrong owner, as with boats KOS fleet was only holding)
 * moves every trip.
 */
export const moveBoatsSchema = z.object({
  boatIds: z.array(z.string().uuid()).min(1, "Pick at least one boat"),
  mode: z.enum(["sale", "correction"], {
    errorMap: () => ({ message: "Say whether the boat was sold or filed under the wrong owner" }),
  }),
  /** Ask or Pre-approved (PORTALS 7.1): required unless the boats move to KOS fleet. */
  ownerApproval: z.enum(OWNER_APPROVALS).optional(),
});

/** A calendar day (YYYY-MM-DD), kept as midday UTC so it reads as that day across US time zones. */
const paidOnSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date")
  .transform((v) => new Date(`${v}T12:00:00Z`))
  .refine((d) => !Number.isNaN(d.getTime()), "Pick the date")
  .refine((d) => d.getTime() < Date.now() + 864e5, "That day hasn't happened yet");

/**
 * Owner pay the team sent outside Stripe, for one trip boat: a Zelle they
 * made, or a payment made before the app tracked payouts.
 */
export const ownerPayoutSchema = z.object({
  tripBoatId: z.string().uuid("Pick the trip"),
  amountDollars: z.coerce
    .number({ invalid_type_error: "Enter the amount" })
    .positive("Enter the amount")
    .max(1_000_000, "Check the amount"),
  method: z.enum(["ZELLE", "OUTSIDE_APP"]).default("ZELLE"),
  paidOn: paidOnSchema,
  reference: optionalText(120),
  /** Off when catching up on payments made before KOS tracked them. */
  notifyOwner: z.boolean().default(true),
});

/** A recorded payout taken back with a correcting row (it's never deleted). */
export const voidPayoutSchema = z.object({
  payoutId: z.string().uuid("That payout isn't there"),
  reason: z.string().trim().min(3, "Say why it's being voided").max(500),
});

/**
 * The Set owner sheet (PORTALS 9.8): an existing owner, or a new one with
 * basic details (how they're paid is optional, and Zelle needs its contact);
 * Ask or Pre-approved with no default (7.1); sale or correction when the boat
 * changes owner (the use case asks for it then); the nets; and whether a new
 * owner is invited to the portal.
 */
export const setBoatOwnerSchema = z
  .object({
    boatId: z.string().uuid("That boat isn't there"),
    ownerAccountId: z.string().uuid("Pick the owner, or add a new one").nullable(),
    name: z.string().trim().max(120).optional(),
    kind: z.enum(["INDIVIDUAL", "BUSINESS"]).default("INDIVIDUAL"),
    contactEmail: ownerAccountSchema.shape.contactEmail,
    contactPhone: optionalText(40),
    paidBy: z.enum(["DIRECT_DEPOSIT", "ZELLE"]).nullable().optional(),
    zelleContact: zelleContactSchema,
    mode: z.enum(["sale", "correction"]).nullable().default(null),
    ownerApproval: z.enum(OWNER_APPROVALS, {
      errorMap: () => ({ message: OWNER_APPROVAL_REQUIRED }),
    }),
    nets: z
      .array(
        z.object({
          rateId: z.string().uuid(),
          ownerNetCents: z.number().int("Nets are whole cents").min(0, "A net can't be negative").max(100_000_000).nullable(),
        })
      )
      .max(50)
      .default([]),
    invite: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.ownerAccountId !== null) return;
    const add = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (!v.name || v.name.length < 2) add("name", "Give the owner a name");
    if (v.paidBy === "ZELLE" && !v.zelleContact) add("zelleContact", "Enter the email or phone their Zelle uses");
    if (v.invite && !v.contactEmail) add("contactEmail", "The invite goes to this email");
  });

/** "Agreed to texts" on the owner face (PORTALS 7.3): ticked after a call, or unticked. */
export const textsAgreedSchema = z.object({ agreed: z.boolean() });
