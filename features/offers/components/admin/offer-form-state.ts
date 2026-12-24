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
import type { OfferFields, OfferGuest, OfferPage } from "../../offer.types";
import { offerFieldsSchema, type OfferFormInput } from "../../offers.validation";
import type { DraftOffer } from "./offer-words";

/**
 * What the offer form holds while it's being filled in, and what it makes of it: the fields it
 * sends, what's missing, what's wrong under each field, the Summary's offer and the money example.
 * Pure. The rules are offerFieldsSchema's, so the form never refuses what the door takes, or the
 * other way round.
 */

/** "Percentage" or "Fixed amount". */
type DiscountType = "PERCENT" | "DOLLARS";

export interface OfferDraft {
  /** As typed. The box shows it in capitals, and cleanOfferCode makes it so. */
  code: string;
  /** Blank: the code is its name. */
  name: string;
  discountType: DiscountType;
  /** The discount value, one for each type: switching back finds it as it was typed. */
  percent: string;
  amount: string;
  minimum: string;
  startsOn: LocalDate;
  /** Null: no end date. */
  bookBy: LocalDate | null;
  openTo: OfferOpenTo;
  picked: OfferGuest[];
  limited: boolean;
  /** The total uses, kept as it was typed while `limited` is off. */
  limit: string;
  showOnSite: boolean;
}

/**
 * Starts nearly done: today, all customers, no end date, unlimited. The code and the discount are
 * left to fill in.
 */
export function newDraft(today: LocalDate): OfferDraft {
  return {
    code: "",
    name: "",
    discountType: "PERCENT",
    percent: "",
    amount: "",
    minimum: "",
    startsOn: today,
    bookBy: null,
    openTo: "ANYONE",
    picked: [],
    limited: false,
    limit: "",
    showOnSite: false,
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

/** An offer as the form opens it. */
export function draftOf(o: SavedOffer): OfferDraft {
  return {
    code: o.code,
    name: o.name === o.code ? "" : o.name,
    discountType: o.percentBps === null ? "DOLLARS" : "PERCENT",
    percent: o.percentBps === null ? "" : String(o.percentBps / 100),
    amount: centsToDollarsInput(o.amountCents),
    minimum: centsToDollarsInput(o.minCharterCents),
    startsOn: localDate(o.startsAt, TEAM_TIMEZONE),
    bookBy: o.endsAt === null ? null : bookByDay(o.endsAt),
    openTo: o.openTo,
    picked: o.picked ?? [],
    limited: o.maxUses !== null,
    limit: o.maxUses === null ? "" : String(o.maxUses),
    showOnSite: o.showOnSite,
  };
}

/** "Duplicate": the same terms from today, with a code and a name of its own to give. */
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

/** The end date the form offers first, when someone wants one. */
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
  if (d.discountType === "PERCENT") return { ...NO_DEAL, percentBps: percentToBps(d.percent) };
  return {
    percentBps: null,
    amountCents: dollarsToCentsInput(d.amount),
    minCharterCents: dollarsToCentsInput(d.minimum),
  };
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
    maxUses: d.limited ? wholeNumber(d.limit) : null,
    showOnSite: d.showOnSite,
    pickedCustomerIds: d.openTo === "PICKED" ? d.picked.map((g) => g.customerId) : [],
  };
}

export type OfferField = keyof OfferFields;
export type OfferFieldErrors = Partial<Record<OfferField, string>>;

/** What the form hands each part of itself. */
export interface OfferFormPart {
  draft: OfferDraft;
  /** Changes the draft, and drops what the server refused of `fields`. */
  set: (change: Partial<OfferDraft>, ...fields: OfferField[]) => void;
  /** They've been through the field. */
  left: (field: OfferField) => () => void;
  /** What to say under it. */
  wrong: (field: OfferField) => string | undefined;
}

/** Everything still to fill in, in the form's order, and what to say under each once it's asked for. */
export function missingFields(d: OfferDraft): { field: OfferField; message: string }[] {
  const fields = fieldsOf(d);
  const steps: { field: OfferField; message: string }[] = [];
  const missing = (field: OfferField, message: string) => steps.push({ field, message });
  if (fields.code === "") missing("code", "Enter a promo code.");
  if (d.discountType === "PERCENT" && fields.percentBps === null) {
    missing("percentBps", "Enter a percentage from 1 to 50.");
  }
  if (d.discountType === "DOLLARS" && fields.amountCents === null) {
    missing("amountCents", "Enter a discount amount.");
  }
  if (d.discountType === "DOLLARS" && fields.minCharterCents === null) {
    missing("minCharterCents", "Enter a minimum charter price.");
  }
  if (d.limited && fields.maxUses === null) {
    missing("maxUses", "Enter the total number of uses.");
  }
  if (d.openTo === "PICKED" && d.picked.length === 0) {
    missing("pickedCustomerIds", "Select at least one customer.");
  }
  return steps;
}

/** What the bar at the bottom calls each field, in the form's order. */
const FIELD_NAMES: Record<OfferField, string> = {
  code: "promo code",
  name: "offer name",
  percentBps: "discount value",
  amountCents: "discount value",
  minCharterCents: "minimum charter price",
  startsOn: "start date",
  bookBy: "end date",
  openTo: "eligibility",
  maxUses: "total uses",
  pickedCustomerIds: "customers",
  showOnSite: "website",
};

/** The form's fields in order, to go to the first that's wrong. */
const FIELD_ORDER = Object.keys(FIELD_NAMES) as readonly OfferField[];

/**
 * What's left to do: "Missing: promo code, discount value", "Check: end date". Null: it can be sent.
 * What the server refused needs a look too, until it's changed.
 */
export function leftToDo(d: OfferDraft, refused: OfferFieldErrors = {}): string | null {
  const missing = missingFields(d);
  if (missing.length > 0) {
    return `Missing: ${missing.map(({ field }) => FIELD_NAMES[field]).join(", ")}`;
  }
  const wrong = firstWrong({ ...offerErrors(d), ...refused });
  return wrong && `Check: ${FIELD_NAMES[wrong]}`;
}

/**
 * The server's refusals, one for each field. One sentence about several fields ("HOLIDAY has been
 * used on a trip, so its terms can't be changed…") is said once, at the first of them.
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

/** What's wrong with each field, the missing ones included. Empty: it can be sent. */
export function offerErrors(d: OfferDraft): OfferFieldErrors {
  const errors: OfferFieldErrors = {};
  const parsed = offerFieldsSchema.safeParse(fieldsOf(d));
  for (const issue of parsed.error?.issues ?? []) {
    const field = issue.path[0] as OfferField;
    errors[field] ??= issue.message;
  }
  // A fixed amount has no percentage to be wrong.
  if (d.discountType === "DOLLARS") delete errors.percentBps;
  // A blank name is the code's, so only the code is missing.
  if (d.name.trim() === "") delete errors.name;
  for (const { field, message } of missingFields(d)) errors[field] = message;
  if (badCharacter(d)) errors.code = "Use only letters and numbers.";
  return errors;
}

/** A dash or an accent never works in a code, however long it gets. */
const badCharacter = (d: OfferDraft): boolean => /[^A-Z0-9]/.test(cleanOfferCode(d.code));

/** Wrong whatever is typed next, so it's said at once: a dash in the code, an end date too early. */
export const saidAtOnce = (d: OfferDraft, field: OfferField): boolean =>
  field === "bookBy" || (field === "code" && badCharacter(d));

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

/**
 * What the deal does on one usual charter, or null until there's a deal to work out. A fixed amount
 * waits for its minimum charter price: what it leaves KOS depends on it.
 */
export function draftExample(d: OfferDraft, serviceFeeBps: Bps): OfferExample | null {
  const deal = dealSoFar(d);
  if (deal === null || (deal.amountCents !== null && deal.minCharterCents === null)) return null;
  return offerExample(deal, serviceFeeBps);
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

/** The offer as its Summary shows it, filled in as far as the form is. */
export function draftOffer(
  d: OfferDraft,
  now: Date,
  { used, turnedOff }: { used: number; turnedOff: boolean } = { used: 0, turnedOff: false }
): DraftOffer {
  const fields = fieldsOf(d);
  const maxUses = inRange(fields.maxUses, 1, 1_000_000) ? fields.maxUses : null;
  const startsAt = offerStartsAt(d.startsOn);
  const endsAt = d.bookBy === null ? null : offerEndsAt(d.bookBy);
  return {
    ...(dealSoFar(d) ?? NO_DEAL),
    code: fields.code,
    openTo: d.openTo,
    pickedCount: d.openTo === "PICKED" ? d.picked.length : 0,
    startsAt,
    endsAt,
    maxUses,
    limitMissing: d.limited && maxUses === null,
    showOnSite: d.showOnSite,
    status: offerStatus(
      { startsAt, endsAt, maxUses, turnedOffAt: turnedOff ? now : null },
      used,
      now
    ),
    used,
  };
}
