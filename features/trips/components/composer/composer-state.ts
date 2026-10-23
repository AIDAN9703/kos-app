import type { BoatForAdminSelect } from "@/features/boats/boat.types";
import type { Channel } from "@/shared/domain/values";
import type { ComposerVM } from "../../trip-page.types";
import { inputToCents } from "../trip-page/money-input";

/**
 * The composer's form state and how it becomes the createTrip input and the
 * previewPrice input. Pure: no React. Amounts are typed as dollars.
 */

export const FALLBACK_TIMEZONE = "America/New_York";

export interface AddOnDraft {
  key: string;
  addOnId: string | null;
  label: string;
  quantity: string;
  /** Typed price; blank uses the boat's (or the catalog's) price for a catalog add-on. */
  unit: string;
}

export interface BoatDraft {
  key: string;
  boatId: string;
  boat: BoatForAdminSelect | null;
  startsAt: string;
  endsAt: string;
  guests: string;
  pickup: string;
  priceMode: "rate" | "hand";
  charter: string;
  /** Blank: the boat's cleaning fee. "0": none. */
  cleaning: string;
  /** Blank: from the rate's net (admins only). */
  ownerPay: string;
  addOns: AddOnDraft[];
}

export interface OtherDraft {
  key: string;
  label: string;
  amount: string;
}

export interface ComposerDraft {
  customer:
    | { kind: "known"; id: string; name: string; email: string | null; phone: string | null }
    | { kind: "new"; name: string; email: string; phone: string };
  boats: BoatDraft[];
  other: OtherDraft[];
  discount: string;
  channel: Channel;
  occasion: string;
  guestNotes: string;
  staffNotes: string;
  staffUserId: string | null;
  broughtByBrokerId: string | null;
}

let seq = 0;
export const nextKey = (prefix: string) => `${prefix}-${seq++}`;

export function emptyBoat(prefill?: Partial<BoatDraft>): BoatDraft {
  return {
    key: nextKey("boat"),
    boatId: "",
    boat: null,
    startsAt: "",
    endsAt: "",
    guests: "2",
    pickup: "",
    priceMode: "rate",
    charter: "",
    cleaning: "",
    ownerPay: "",
    addOns: [],
    ...prefill,
  };
}

/** The first boat, from the inquiry or the page's ?boatId= and ?date=. */
export function initialDraft(data: ComposerVM): ComposerDraft {
  const p = data.prefill;
  const boat: BoatForAdminSelect | null = p.boat
    ? {
        id: p.boat.id,
        name: p.boat.name,
        mainImage: null,
        capacity: p.boat.capacity,
        locationLabel: null,
        cleaningFee: null,
        depositAmount: null,
        crewRequired: null,
        timezone: p.boat.timezone,
      }
    : null;
  return {
    customer: data.customer
      ? { kind: "known", ...data.customer }
      : { kind: "new", name: "", email: "", phone: "" },
    boats: [
      emptyBoat({
        boatId: boat?.id ?? "",
        boat,
        startsAt: p.startsAt ? p.startsAt.toISOString() : "",
        endsAt: p.endsAt ? p.endsAt.toISOString() : "",
        guests: p.guestCount ? String(p.guestCount) : "2",
      }),
    ],
    other: [],
    discount: "",
    channel: p.channel,
    occasion: p.occasion ?? "",
    guestNotes: data.inquiry?.message ?? "",
    staffNotes: "",
    staffUserId: null,
    broughtByBrokerId: null,
  };
}

/** A boat with a boat, both times and a guest count: it can be priced. */
export function boatReady(b: BoatDraft): boolean {
  const guests = Number.parseInt(b.guests, 10);
  return Boolean(b.boatId && b.startsAt && b.endsAt) && guests >= 1;
}

const blankToUndefined = (text: string): number | undefined => {
  if (text.trim() === "") return undefined;
  return inputToCents(text) ?? undefined;
};

/**
 * One boat's price choices: the rate, or the typed price (blank refuses the
 * rate, so it reads as "enter its price"); cleaning as typed, else the
 * boat's; owner pay as typed, else from the rate's net.
 */
function boatPrice(b: BoatDraft, canSetOwnerPay: boolean) {
  const charter = b.priceMode === "hand" ? blankToUndefined(b.charter) : undefined;
  return {
    charterUnitCents: charter,
    useRate: b.priceMode === "rate" ? true : charter === undefined ? false : undefined,
    cleaningCents: b.cleaning.trim() === "" ? undefined : (inputToCents(b.cleaning) ?? undefined),
    ownerPayCents:
      canSetOwnerPay && b.ownerPay.trim() !== "" ? (inputToCents(b.ownerPay) ?? undefined) : undefined,
  };
}

/** The boats' prices and the add-ons, as createTrip's `price` (boatIndex places them). */
function priceSpec(d: ComposerDraft, readyBoats: BoatDraft[], canSetOwnerPay: boolean) {
  return {
    boats: readyBoats.map((b, boatIndex) => ({ boatIndex, ...boatPrice(b, canSetOwnerPay) })),
    addOns: readyBoats.flatMap((b, boatIndex) =>
      b.addOns.map((a) => ({
        boatIndex,
        tripBoatId: null,
        addOnId: a.addOnId,
        label: a.label.trim() || undefined,
        quantity: Number.parseInt(a.quantity, 10) || 1,
        unitCents: blankToUndefined(a.unit),
      }))
    ),
    discountCents: blankToUndefined(d.discount),
    other: d.other
      .filter((o) => o.label.trim() !== "" || o.amount.trim() !== "")
      .map((o) => ({ label: o.label.trim() || "Other", cents: inputToCents(o.amount) ?? 0 })),
  };
}

/** What previewPrice reads: the boats that can be priced, and the price choices. */
export function previewInput(d: ComposerDraft, canSetOwnerPay: boolean) {
  const ready = d.boats.filter(boatReady);
  const spec = priceSpec(d, ready, canSetOwnerPay);
  return {
    channel: d.channel,
    boats: ready.map((b) => ({
      boatId: b.boatId,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      guestCount: Number.parseInt(b.guests, 10),
      ...boatPrice(b, canSetOwnerPay),
    })),
    addOns: spec.addOns.map(({ tripBoatId: _t, ...a }) => a),
    discountCents: spec.discountCents,
    other: spec.other,
  };
}

/** createTrip's input without the customer (convertInquiry's `trip`). */
export function tripInput(
  d: ComposerDraft,
  o: {
    canSetOwnerPay: boolean;
    /** False saves the trip unpriced (no boat has a price yet): staff price it on its page. */
    priced: boolean;
    send: { email: boolean; sms: boolean; holdHours: number } | null;
    acknowledgeWarnings: boolean;
  }
) {
  const ready = d.boats.filter(boatReady);
  return {
    boats: ready.map((b) => ({
      boatId: b.boatId,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      guestCount: Number.parseInt(b.guests, 10),
      pickupLocation: b.pickup,
    })),
    channel: d.channel,
    staffUserId: d.staffUserId,
    broughtByBrokerId: d.broughtByBrokerId,
    occasion: d.occasion,
    guestNotes: d.guestNotes,
    staffNotes: d.staffNotes,
    price: o.priced
      ? { ...priceSpec(d, ready, o.canSetOwnerPay), acknowledgeWarnings: o.acknowledgeWarnings }
      : undefined,
    send: o.send,
    acknowledgeWarnings: o.acknowledgeWarnings,
  };
}

/** Anything priced besides the charters: add-ons, other lines, a discount. */
export function hasExtras(d: ComposerDraft): boolean {
  return (
    d.boats.some((b) => b.addOns.length > 0) ||
    d.other.length > 0 ||
    (inputToCents(d.discount) ?? 0) > 0
  );
}

/** The customer as createTrip takes it: an existing one, or the details to find or create one. */
export function customerInput(d: ComposerDraft) {
  if (d.customer.kind === "known") return { customerId: d.customer.id };
  const email = d.customer.email.trim();
  const phone = d.customer.phone.trim();
  return {
    name: d.customer.name,
    email: email || null,
    phone: phone || null,
    source: "staff",
  };
}
