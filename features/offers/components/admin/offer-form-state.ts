import { centsToDollarsInput, dollarsToCentsInput } from "@/features/boats/boat-presentation";
import { addDays, localDate, TEAM_TIMEZONE, type LocalDate } from "@/shared/domain/local-time";
import type { OfferOpenTo } from "@/shared/domain/values";
import type { Bps } from "@/shared/money/types";
import {
  bookByDay,
  cleanOfferCode,
  offerEndsAt,
  offerExample,
  offerStartsAt,
  offerStatus,
  type OfferExample,
} from "../../domain/offer-rules";
import type { OfferFields, OfferGuest, OfferListItem, OfferPage } from "../../offer.types";
import { offerFieldsSchema, type OfferFormInput } from "../../offers.validation";

/**
 * What Make an offer holds while it's being filled in, and what it makes of it: the fields it
 * sends, the next thing missing (the gold button names it), what's wrong under each field, the
 * ticket and the money example. Pure. The rules are offerFieldsSchema's, so the form never
 * refuses what the door takes, or the other way round.
 */

/** The four big answers to "What do they get?". The last two are typed. */
export type DealChoice = "FIVE" | "TEN" | "PERCENT" | "DOLLARS";

export interface OfferDraft {
  /** Null until one is picked: a discount is never the default. */
  deal: DealChoice | null;
  percent: string;
  amount: string;
  minimum: string;
  /** As typed. The box shows it in capitals, and cleanOfferCode makes it so. */
  code: string;
  openTo: OfferOpenTo;
  picked: OfferGuest[];
  startsOn: LocalDate;
  /** Null: no last day. */
  bookBy: LocalDate | null;
  /** Null: no limit. */
  limit: string | null;
  showOnSite: boolean;
  /** Blank: the code is its name. */
  name: string;
}

/** Starts nearly done: today, anyone, no last day, no limit. The deal and the code are left to pick. */
export function newDraft(today: LocalDate): OfferDraft {
  return {
    deal: null,
    percent: "",
    amount: "",
    minimum: "",
    code: "",
    openTo: "ANYONE",
    picked: [],
    startsOn: today,
    bookBy: null,
    limit: null,
    showOnSite: false,
    name: "",
  };
}

type SavedOffer = Pick<
  OfferPage,
  | "name"
  | "code"
  | "percentBps"
  | "amountCents"
  | "minCharterCents"
  | "openTo"
  | "startsAt"
  | "endsAt"
  | "maxUses"
  | "showOnSite"
  | "picked"
>;

function dealOf(percentBps: Bps | null): DealChoice {
  if (percentBps === null) return "DOLLARS";
  if (percentBps === 500) return "FIVE";
  return percentBps === 1000 ? "TEN" : "PERCENT";
}

/** An offer as the form opens it. */
export function draftOf(o: SavedOffer): OfferDraft {
  const deal = dealOf(o.percentBps);
  return {
    deal,
    percent: deal === "PERCENT" ? String(o.percentBps! / 100) : "",
    amount: centsToDollarsInput(o.amountCents),
    minimum: centsToDollarsInput(o.minCharterCents),
    code: o.code,
    openTo: o.openTo,
    picked: o.picked ?? [],
    startsOn: localDate(o.startsAt, TEAM_TIMEZONE),
    bookBy: o.endsAt === null ? null : bookByDay(o.endsAt),
    limit: o.maxUses === null ? null : String(o.maxUses),
    showOnSite: o.showOnSite,
    name: o.name === o.code ? "" : o.name,
  };
}

/** "Copy into a new offer": the same deal from today, with a code and a name of its own to give. */
export function copyDraft(o: SavedOffer, today: LocalDate): OfferDraft {
  const draft = draftOf(o);
  return {
    ...draft,
    code: "",
    name: "",
    startsOn: draft.startsOn > today ? draft.startsOn : today,
    bookBy: draft.bookBy !== null && draft.bookBy >= today ? draft.bookBy : null,
  };
}

/** The last day the form offers first, when someone wants one. */
export const suggestedLastDay = (startsOn: LocalDate): LocalDate => addDays(startsOn, 14);

/** "7.5" or "7.5%" → 750; blank → null; anything else NaN, for the schema to refuse. */
function percentToBps(text: string): Bps | null {
  const t = text.trim().replace(/%$/, "").trim();
  if (t === "") return null;
  return /^\d{1,3}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN;
}

type DraftDeal = Pick<OfferFields, "percentBps" | "amountCents" | "minCharterCents">;

const NO_DEAL: DraftDeal = { percentBps: null, amountCents: null, minCharterCents: null };

function dealFields(d: OfferDraft): DraftDeal {
  switch (d.deal) {
    case null:
      return NO_DEAL;
    case "FIVE":
      return { ...NO_DEAL, percentBps: 500 };
    case "TEN":
      return { ...NO_DEAL, percentBps: 1000 };
    case "PERCENT":
      return { ...NO_DEAL, percentBps: percentToBps(d.percent) };
    case "DOLLARS":
      return {
        percentBps: null,
        amountCents: dollarsToCentsInput(d.amount),
        minCharterCents: dollarsToCentsInput(d.minimum),
      };
  }
}

/** A whole number typed in a box; blank → null, anything else NaN. */
function wholeNumber(text: string): number | null {
  const t = text.replace(/[,\s]/g, "");
  if (t === "") return null;
  return /^\d+$/.test(t) ? Number(t) : Number.NaN;
}

/** What the form sends. */
export function fieldsOf(d: OfferDraft): OfferFormInput {
  const code = cleanOfferCode(d.code);
  return {
    ...dealFields(d),
    code,
    name: d.name.trim() || code,
    openTo: d.openTo,
    startsOn: d.startsOn,
    bookBy: d.bookBy,
    maxUses: d.limit === null ? null : wholeNumber(d.limit),
    showOnSite: d.showOnSite,
    pickedCustomerIds: d.openTo === "PICKED" ? d.picked.map((g) => g.customerId) : [],
  };
}

export type OfferField = keyof OfferFields;
export type OfferFieldErrors = Partial<Record<OfferField, string>>;

interface MissingStep {
  field: OfferField;
  /** The gold button's words until it's done. */
  button: string;
  /** Under the field, once the button has been pressed. */
  message: string;
}

/** Everything still to fill in, in the form's order. The gold button names the first and goes there. */
export function missingSteps(d: OfferDraft): MissingStep[] {
  const fields = fieldsOf(d);
  const steps: MissingStep[] = [];
  const missing = (field: OfferField, button: string, message: string) =>
    steps.push({ field, button, message });
  if (d.deal === null) missing("percentBps", "Pick what they get", "Pick one of these.");
  if (d.deal === "PERCENT" && fields.percentBps === null) {
    missing("percentBps", "Type the percent", "Type a percent, 1 to 50.");
  }
  if (d.deal === "DOLLARS" && fields.amountCents === null) {
    missing("amountCents", "Type how much off", "Type how much comes off.");
  }
  if (d.deal === "DOLLARS" && fields.minCharterCents === null) {
    missing("minCharterCents", "Type the smallest charter", "Type the smallest charter it's for.");
  }
  if (fields.code === "") missing("code", "Type a code", "Type a code.");
  if (d.openTo === "PICKED" && d.picked.length === 0) {
    missing("pickedCustomerIds", "Pick a guest", "Pick at least one guest.");
  }
  if (d.limit !== null && fields.maxUses === null) {
    missing("maxUses", "Type the limit", "Type how many times.");
  }
  return steps;
}

/** The form's fields in order, to go to the first that's wrong. */
const FIELD_ORDER: readonly OfferField[] = [
  "percentBps",
  "amountCents",
  "minCharterCents",
  "code",
  "openTo",
  "pickedCustomerIds",
  "startsOn",
  "bookBy",
  "maxUses",
  "showOnSite",
  "name",
];

/**
 * The server's refusals, one for each field. One sentence about several fields ("HOLIDAY is on a
 * trip, so what it gives can't change…") is said once, at the first of them.
 */
export function refusedFields(refused: Record<string, readonly string[]>): OfferFieldErrors {
  const under: OfferFieldErrors = {};
  const said = new Set<string>();
  for (const field of FIELD_ORDER) {
    const message = refused[field]?.[0];
    if (message === undefined || said.has(message)) continue;
    said.add(message);
    under[field] = message;
  }
  return under;
}

export const firstWrong = (errors: OfferFieldErrors): OfferField | null =>
  FIELD_ORDER.find((field) => errors[field] !== undefined) ?? null;

/** What's wrong with each field, missing ones in the form's own words. Empty: it can be sent. */
export function offerErrors(d: OfferDraft): OfferFieldErrors {
  const errors: OfferFieldErrors = {};
  const parsed = offerFieldsSchema.safeParse(fieldsOf(d));
  for (const issue of parsed.error?.issues ?? []) {
    const field = issue.path[0] as OfferField;
    errors[field] ??= issue.message;
  }
  // Dollars off have no percent to be wrong.
  if (d.deal === "DOLLARS") delete errors.percentBps;
  for (const step of [...missingSteps(d)].reverse()) errors[step.field] = step.message;
  // Said as they type it: a dash or an accent never works, however long the code gets.
  const code = cleanOfferCode(d.code);
  if (/[^A-Z0-9]/.test(code)) errors.code = "Use only letters and numbers.";
  return errors;
}

const inRange = (n: number | null, least: number, most: number): n is number =>
  n !== null && Number.isInteger(n) && n >= least && n <= most;

/** The deal so far, as far as it makes sense: a half-typed one is left out rather than guessed at. */
function dealSoFar(d: OfferDraft): DraftDeal | null {
  const deal = dealFields(d);
  if (inRange(deal.percentBps, 100, 5000)) return deal;
  if (!inRange(deal.amountCents, 1, 100_000_000)) return null;
  return {
    ...deal,
    minCharterCents: inRange(deal.minCharterCents, 1, 100_000_000) ? deal.minCharterCents : null,
  };
}

/** What the deal does on one usual charter, or null until there's a deal to work out. */
export function draftExample(d: OfferDraft, serviceFeeBps: Bps): OfferExample | null {
  const deal = dealSoFar(d);
  return deal && offerExample(deal, serviceFeeBps);
}

/** A saved offer whose deal the form hasn't touched: saving its dates never asks about money again. */
export function sameDeal(a: OfferDraft, b: OfferDraft): boolean {
  const [x, y] = [dealFields(a), dealFields(b)];
  return (
    x.percentBps === y.percentBps &&
    x.amountCents === y.amountCents &&
    x.minCharterCents === y.minCharterCents
  );
}

type Counts = Pick<OfferListItem, "used" | "booked">;

/** The offer as its ticket shows it, filled in as far as the form is. */
export type TicketOffer = Omit<OfferListItem, "id" | "name">;

export function draftTicket(
  d: OfferDraft,
  now: Date,
  counts: Counts & { turnedOff: boolean } = { used: 0, booked: 0, turnedOff: false }
): TicketOffer {
  const fields = fieldsOf(d);
  const deal = dealSoFar(d) ?? NO_DEAL;
  const maxUses = inRange(fields.maxUses, 1, 1_000_000) ? fields.maxUses : null;
  const startsAt = offerStartsAt(d.startsOn);
  const endsAt = d.bookBy === null ? null : offerEndsAt(d.bookBy);
  return {
    ...deal,
    code: fields.code,
    openTo: d.openTo,
    pickedCount: d.openTo === "PICKED" ? d.picked.length : 0,
    startsAt,
    endsAt,
    maxUses,
    showOnSite: d.showOnSite,
    status: offerStatus(
      { startsAt, endsAt, maxUses, turnedOffAt: counts.turnedOff ? now : null },
      counts.used,
      now
    ),
    used: counts.used,
    booked: counts.booked,
  };
}
