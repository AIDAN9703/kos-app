import { z } from "zod";
import {
  CANCEL_REASONS,
  CHANNELS,
  CHECKOUT_OPTIONS,
  CONTACT_METHODS,
  LOST_REASONS,
  REGION_IDS,
  OWNER_DECLINE_REASONS,
  STAFF_ANSWER_VIAS,
  TRIP_COST_KINDS,
  TRIP_STAGES,
} from "@/shared/domain/values";
import type { AttentionFlag } from "./domain/attention";
import type {
  AddOnSelection,
  CreateTripInput,
  GuestTripInput,
  PriceTripInput,
  TripBoatInput,
  TripListFilters,
} from "./trip.types";

/**
 * The trip doors' input schemas (parseOrThrow(schema, raw)). Each one's
 * output is the use case's input, checked at compile time below. Text is
 * trimmed; an optional text that's blank or null clears it, and one left out
 * keeps it. Times come as ISO strings or Dates.
 */

const id = z.string().uuid("That id isn't valid.");
const cents = z.number().int("Whole cents only.").min(0, "0 or more.").max(1_000_000_000_00);
const when = z.coerce.date({ invalid_type_error: "Pick a date and time." });
const line = (max: number) => z.string().trim().max(max);
const note = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));
const required = (max: number, message: string) => z.string().trim().min(1, message).max(max);
const holdHours = z.number().int().min(1, "At least an hour.").max(336, "Up to 14 days.");
const ack = z.boolean().optional();
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

export const tripIdSchema = z.object({ tripId: id });

export const tripBoatInputSchema = z
  .object({
    boatId: id,
    startsAt: when,
    endsAt: when,
    guestCount: z.number().int().min(1, "At least one guest.").max(1000),
    pickupLocation: note(500),
  })
  .refine((b) => b.endsAt.getTime() > b.startsAt.getTime(), {
    message: "The trip has to end after it starts.",
    path: ["endsAt"],
  });

export const addOnSelectionSchema = z.object({
  tripBoatId: id.nullable().default(null),
  boatIndex: z.number().int().min(0).optional(),
  addOnId: id.nullable().default(null),
  label: line(200).optional(),
  quantity: z.number().int().min(1).max(1000),
  unitCents: cents.optional(),
});

const priceFields = {
  addOns: z.array(addOnSelectionSchema).max(50).default([]),
  discountCents: cents.optional(),
  other: z
    .array(
      z.object({
        tripBoatId: id.nullable().optional(),
        label: required(200, "Name the line."),
        cents,
      })
    )
    .max(20)
    .optional(),
  notifyGuest: z.boolean().optional(),
  acknowledgeWarnings: ack,
};

const boatPriceFields = {
  charterUnitCents: cents.optional(),
  useRate: z.boolean().optional(),
  cleaningCents: cents.nullable().optional(),
  ownerPayCents: cents.nullable().optional(),
};

export const priceTripSchema = z.object({
  tripId: id,
  boats: z
    .array(
      z.object({
        tripBoatId: id,
        charterQuantity: z.number().int().min(1).max(1000).optional(),
        ...boatPriceFields,
      })
    )
    .max(20)
    .default([]),
  ...priceFields,
});

const contactSchema = z.object({
  name: required(200, "Enter the guest's name."),
  email: z.string().trim().toLowerCase().email("That email isn't valid.").max(320).nullish(),
  phone: line(40).nullish(),
  relayEmail: z.string().trim().email().max(320).nullish(),
  socialHandle: line(100).nullish(),
  company: line(200).nullish(),
  source: line(100).default("staff"),
});

export const customerRefSchema = z.union([z.object({ customerId: id }).strict(), contactSchema]);

/** "I already have the owner's OK" (PORTALS 7.2.2): how the owner said yes, and a note if staff like. */
export const ownerOkSchema = z
  .object({ via: z.enum(STAFF_ANSWER_VIAS), note: note(1000) })
  .nullable()
  .optional();

export const createTripSchema = z.object({
  customer: customerRefSchema,
  boats: z.array(tripBoatInputSchema).min(1, "Pick a boat.").max(10),
  channel: z.enum(CHANNELS),
  // No inquiryId: only convertInquiry links a trip to an inquiry (it checks
  // access to the inquiry and marks it Converted).
  staffUserId: id.nullish(),
  broughtByBrokerId: id.nullish(),
  occasion: note(200),
  guestNotes: note(5000),
  staffNotes: note(5000),
  price: z
    .object({
      boats: z
        .array(z.object({ boatIndex: z.number().int().min(0), ...boatPriceFields }))
        .max(10)
        .optional(),
      ...priceFields,
    })
    .optional(),
  send: z
    .object({ email: z.boolean(), sms: z.boolean(), holdHours: holdHours.optional() })
    .nullish(),
  ownerOk: ownerOkSchema,
  acknowledgeWarnings: ack,
});

export const updateTripDetailsSchema = z.object({
  tripId: id,
  boats: z
    .array(
      z.object({
        tripBoatId: id,
        startsAt: when.optional(),
        endsAt: when.optional(),
        guestCount: z.number().int().min(1).max(1000).optional(),
        pickupLocation: note(500),
      })
    )
    .max(10)
    .optional(),
  occasion: note(200),
  guestNotes: note(5000),
  staffNotes: note(5000),
  channel: z.enum(CHANNELS).optional(),
  acknowledgeWarnings: ack,
});

export const addTripBoatSchema = z.object({
  tripId: id,
  boat: tripBoatInputSchema,
  acknowledgeWarnings: ack,
});

export const swapTripBoatSchema = z.object({
  tripBoatId: id,
  boatId: id,
  reprice: z.boolean().default(false),
  acknowledgeWarnings: ack,
});

export const dropTripBoatSchema = z.object({
  tripBoatId: id,
  reason: required(500, "Say why the boat is dropped."),
});

export const setOwnerPaySchema = z.object({
  tripBoatId: id,
  ownerPayCents: cents.nullable(),
  note: note(1000),
});

export const setTripCostsSchema = z.object({
  tripId: id,
  costs: z
    .array(
      z.object({
        kind: z.enum(TRIP_COST_KINDS),
        tripBoatId: id.nullable().default(null),
        label: note(200).transform((v) => v ?? null),
        vendor: note(200).transform((v) => v ?? null),
        amountCents: cents,
      })
    )
    .max(50),
  captainCosts: z
    .array(z.object({ tripBoatId: id, cents: cents.nullable() }))
    .max(10)
    .optional(),
});

export const setPaymentScheduleSchema = z.object({
  tripId: id,
  depositBps: z.number().int().min(0).max(10_000).optional(),
  balanceDueOn: localDate.nullable().optional(),
});

export const sendQuoteSchema = z.object({
  tripId: id,
  email: z.boolean(),
  sms: z.boolean(),
  holdHours: holdHours.optional(),
  acknowledgeWarnings: ack,
  ownerOk: ownerOkSchema,
});

export const extendQuoteHoldSchema = z.object({ tripId: id, hours: holdHours });

export const reserveWithoutPaymentSchema = z.object({
  tripId: id,
  reason: required(500, "Say why this trip can pay later."),
});

/**
 * The owner's answer (PORTALS 7.6–7.7): yes, or no with a reason and the
 * "Block these dates on my calendar" tick (on unless sent false).
 */
export const ownerAnswerSchema = z.discriminatedUnion("answer", [
  z.object({ answer: z.literal("YES") }),
  z.object({
    answer: z.literal("NO"),
    reason: z.enum(OWNER_DECLINE_REASONS, { errorMap: () => ({ message: "Pick a reason." }) }),
    blockDates: z.boolean().optional(),
  }),
]);

/** Answer for the owner (2.2): what they said, how, and a note if staff like. */
export const answerForOwnerSchema = z.intersection(
  z.object({
    tripBoatId: id,
    via: z.enum(STAFF_ANSWER_VIAS),
    note: z.string().trim().max(1000).nullish(),
  }),
  ownerAnswerSchema
);

/** The owner portal's answer: one of their charters. */
export const answerInPortalSchema = z.intersection(z.object({ tripBoatId: id }), ownerAnswerSchema);

export const askOwnerAgainSchema = z.object({ tripBoatId: id });

export const assignCaptainSchema = z.object({
  tripBoatId: id,
  captainUserId: id.nullable(),
  costCents: cents.nullable().optional(),
  acknowledgeWarnings: ack,
});

export const setCrewSchema = z.object({
  tripBoatId: id,
  crew: z.array(z.object({ userId: id, role: note(100).transform((v) => v ?? null) })).max(20),
});

export const markTripLostSchema = z.object({
  tripId: id,
  reason: z.enum(LOST_REASONS),
  note: note(2000),
});

/** The Cancel and refund dialog (cancelAndRefundFlow). */
export const cancelAndRefundSchema = z.object({
  tripId: id,
  reason: z.enum(CANCEL_REASONS),
  note: note(2000),
  notifyGuest: z.boolean().default(true),
  /** Tell the owner (wave 2's open item): owner.trip_cancelled to each owner who knew of it. */
  notifyOwners: z.boolean().default(true),
  refundCents: cents,
  sentPaymentIds: z.array(id).max(50).default([]),
  /** Each owner's pay, decided in the dialog (admins): no Decide step follows. */
  ownerPay: z.array(z.object({ tripBoatId: id, ownerPayCents: cents })).max(20).default([]),
  /** The form's one-time key: a double click sends the same key and refunds once. */
  idempotencyKey: z.string().trim().min(8).max(80),
});

/** Send the balance link (sendBalanceLink). */
export const sendBalanceLinkSchema = z.object({
  tripId: id,
  email: z.boolean(),
  sms: z.boolean(),
});

export const setBroughtBySchema = z.object({ tripId: id, brokerId: id.nullable() });

export const addTripNoteSchema = z.object({
  tripId: id,
  content: required(5000, "Write the note first."),
});

export const logTripContactSchema = z.object({
  tripId: id,
  method: z.enum(CONTACT_METHODS),
  summary: required(5000, "Say what was discussed."),
});

const ATTENTION_FLAGS = [
  "PAID_NOT_RESERVED",
  "REFUND_DUE",
  "BALANCE_OVERDUE",
  "NOT_CONFIRMED_SOON",
  "HOLD_EXPIRING",
  "OWNER_PAY_MISSING",
  "OWNER_PAY_DECISION",
  "REFUND_NEEDS_REVIEW",
  "DISPUTE_OPEN",
  "IMPORT_CLASH",
  "PAYMENT_ON_CLOSED_TRIP",
] as const satisfies readonly AttentionFlag[];

/** A list in a query string: "A,B" or ["A", "B"]. */
const listOf = <T extends [string, ...string[]]>(values: T) =>
  z.preprocess(
    (v) => (typeof v === "string" ? v.split(",").filter(Boolean) : v),
    z.array(z.enum(values))
  );

/** The board's filters, from search params or a form: numbers and dates may come as strings. */
export const tripListFiltersSchema = z.object({
  stages: listOf([...TRIP_STAGES]).optional(),
  staff: z.union([z.enum(["me", "unassigned"]), id]).optional(),
  regionId: z.enum(REGION_IDS).optional(),
  from: when.optional(),
  to: when.optional(),
  text: line(200).optional(),
  boatId: id.optional(),
  customerId: id.optional(),
  attention: z.enum(ATTENTION_FLAGS).optional(),
  sort: z.enum(["start", "created", "updated"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** A guest's request to book or Instant Book: one boat, and add-ons picked from the boat's list. */
export const guestTripSchema = z.object({
  boat: tripBoatInputSchema,
  addOns: z
    .array(z.object({ addOnId: id, quantity: z.number().int().min(1).max(100) }))
    .max(30)
    .default([])
    .transform((list): AddOnSelection[] =>
      list.map((a) => ({ tripBoatId: null, addOnId: a.addOnId, quantity: a.quantity }))
    ),
  occasion: note(200),
  guestNotes: note(2000),
  smsConsent: z.boolean().optional(),
});

export const instantBookSchema = guestTripSchema.extend({ option: z.enum(CHECKOUT_OPTIONS) });

// Each schema's output fits its use case's input (a mismatch fails typecheck).
type Fits<T, U> = T extends U ? true : false;
type Assert<T extends true> = T;
export type _SchemasFit = [
  Assert<Fits<z.output<typeof tripBoatInputSchema>, TripBoatInput>>,
  Assert<Fits<z.output<typeof addOnSelectionSchema>, AddOnSelection>>,
  Assert<Fits<z.output<typeof priceTripSchema>, PriceTripInput>>,
  Assert<Fits<z.output<typeof createTripSchema>, CreateTripInput>>,
  Assert<Fits<z.output<typeof guestTripSchema>, GuestTripInput>>,
  Assert<Fits<z.output<typeof tripListFiltersSchema>, TripListFilters>>,
];
