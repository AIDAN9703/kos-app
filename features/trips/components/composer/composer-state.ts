import { draftEconomics, type DraftEconomics } from "@/features/availability/domain/draft-money";
import type { ApprovalKind } from "@/features/availability/domain/free-boats";
import {
  DEFAULT_SLOT_LENGTH,
  DEFAULT_START_MINUTE,
  slotOf,
  slotWindow,
  type SlotLength,
} from "@/features/availability/domain/slot";
import type { FreeBoatCard } from "@/features/availability/fleet.types";
import type { ClientBrokerOption, CustomerOption } from "@/features/customers/customer.types";
import {
  DEFAULT_TIMEZONE,
  localDate,
  type LocalDate,
  minutesAfterLocalMidnight,
} from "@/shared/domain/local-time";
import {
  isMarketplace,
  type BookingSource,
  type RegionId,
  type StaffAnswerVia,
} from "@/shared/domain/values";
import { nextKey } from "@/shared/lib/utils/general-utils";
import type { ComposerVM, PricePreview } from "../../trip-page.types";
import { inputToCents } from "../trip-page/money-input";

/**
 * The composer's form state (PORTALS 9.4) and how it becomes the createTrip
 * and previewPrice inputs, a lead, and the money panel's "Where it goes".
 * Pure: no React. Amounts are typed as dollars.
 *
 * One slot (date, start, length, group, region) is the trip's time on every
 * boat's own clock; Free boats picks the boats for it.
 */

/** When and who: the slot Free boats looks for, and the trip's time. */
export interface SlotDraft {
  /** "" until a day is picked. */
  date: LocalDate | "";
  startMinute: number;
  length: SlotLength;
  /** The typed group size. */
  guests: string;
  regionId: RegionId | null;
}

/** A boat picked for the trip: what the form and the money panel show about it. */
export interface PickedBoat {
  id: string;
  name: string;
  timezone: string;
  capacity: number;
  model: string | null;
  image: string | null;
  /** Unknown (null) for a boat that came in by ?boatId= and isn't on the free list. */
  ownerName: string | null;
  ownerIsHouse: boolean | null;
  approval: ApprovalKind | null;
}

export interface BoatDraft {
  key: string;
  boat: PickedBoat;
  /** Guests on this boat, when the trip has more than one; blank takes the slot's. */
  guests: string;
  pickup: string;
  priceMode: "rate" | "hand";
  charter: string;
  /** Blank: the boat's cleaning fee. "0": none. */
  cleaning: string;
  /** Blank: from the rate's net (admins only). */
  ownerPay: string;
}

export interface AddOnDraft {
  key: string;
  addOnId: string | null;
  label: string;
  quantity: string;
  /** Typed price; blank uses the boat's (or the catalog's) price for a catalog add-on. */
  unit: string;
}

export interface OtherDraft {
  key: string;
  label: string;
  amount: string;
}

export interface ComposerDraft {
  customer:
    | ({ kind: "known" } & CustomerOption)
    | { kind: "new"; name: string; email: string; phone: string };
  slot: SlotDraft;
  boats: BoatDraft[];
  /** On the first boat (add-ons are priced for their boat). */
  addOns: AddOnDraft[];
  other: OtherDraft[];
  /** The guest's code, as typed; blank for none. */
  code: string;
  /** Money off by hand (admins). Never the code's. */
  discount: string;
  source: BookingSource;
  occasion: string;
  guestNotes: string;
  staffNotes: string;
  staffUserId: string | null;
}

export function pickedFromCard(card: FreeBoatCard): PickedBoat {
  return {
    id: card.boatId,
    name: card.name,
    timezone: card.timezone,
    capacity: card.capacity,
    model: card.model,
    image: card.image,
    ownerName: card.ownerName,
    ownerIsHouse: card.ownerIsHouse,
    approval: card.approval,
  };
}

export function newBoat(boat: PickedBoat): BoatDraft {
  return {
    key: nextKey("boat"),
    boat,
    guests: "",
    pickup: "",
    priceMode: "rate",
    charter: "",
    cleaning: "",
    ownerPay: "",
  };
}

/**
 * The first draft: the guest (the lead's, or ?customerId=), the slot (the
 * prefilled start and length on the boat's clock, else 10 AM for 4 hours on
 * the lead's day), the prefilled boat, and the lead's region, source,
 * occasion and message.
 */
export function initialDraft(data: ComposerVM): ComposerDraft {
  const p = data.prefill;
  const timezone = p.boat?.timezone ?? DEFAULT_TIMEZONE;
  const fromStart = p.startsAt && p.endsAt ? slotOf(p.startsAt, p.endsAt, timezone) : null;
  return {
    customer: data.customer
      ? { kind: "known", ...data.customer }
      : { kind: "new", name: "", email: "", phone: "" },
    slot: {
      date: fromStart?.date ?? data.inquiry?.preferredDate ?? "",
      startMinute: fromStart?.startMinute ?? DEFAULT_START_MINUTE,
      length: fromStart?.length ?? DEFAULT_SLOT_LENGTH,
      guests: p.guestCount ? String(p.guestCount) : "2",
      regionId: data.inquiry?.regionId ?? null,
    },
    boats: p.boat
      ? [
          newBoat({
            id: p.boat.id,
            name: p.boat.name,
            timezone,
            capacity: p.boat.capacity,
            model: null,
            image: null,
            ownerName: null,
            ownerIsHouse: null,
            approval: null,
          }),
        ]
      : [],
    addOns: [],
    other: [],
    code: "",
    discount: "",
    source: p.source,
    occasion: p.occasion ?? "",
    guestNotes: data.inquiry?.message ?? "",
    staffNotes: "",
    staffUserId: null,
  };
}

/**
 * Who "Assigned to" is with nobody picked: the draft sends null and the
 * server decides it the same way (assigneeForNew). A trip built from a lead
 * keeps the lead's assignee while they may have it (the composer's data
 * gives one only then); a guest on file who is a broker's client (`broker`,
 * the team's) goes to their broker, but never on a marketplace's source;
 * anyone else's to the viewer. A new guest's broker isn't known here.
 */
export function defaultAssignee(
  data: Pick<ComposerVM, "inquiry" | "viewer">,
  d: Pick<ComposerDraft, "customer" | "source">
): { userId: string; name: string; broker: boolean } {
  const broker = d.customer.kind === "known" ? (d.customer.broker ?? null) : null;
  const lead = data.inquiry?.assignee;
  if (lead) return { ...lead, broker: lead.userId === broker?.userId };
  if (broker && !isMarketplace(d.source)) {
    return { userId: broker.userId, name: broker.name, broker: true };
  }
  return { userId: data.viewer.userId, name: "Me", broker: false };
}

/** What "Assigned to" reads with nobody picked: "Me", "Coast Charters (their broker)" or an admin's name. */
export function assignDefaultLabel(
  data: Pick<ComposerVM, "inquiry" | "viewer">,
  d: Pick<ComposerDraft, "customer" | "source">
): string {
  const who = defaultAssignee(data, d);
  if (who.userId === data.viewer.userId) return "Me";
  return who.broker ? `${who.name} (their broker)` : who.name;
}

/**
 * The broker the trip goes to (the one picked, else the default), with
 * their rate, for the commission estimate: only the guest's own broker
 * earns. Null when it goes to an admin.
 */
export function tripBroker(
  data: Pick<ComposerVM, "inquiry" | "viewer">,
  d: Pick<ComposerDraft, "customer" | "source" | "staffUserId">
): ClientBrokerOption | null {
  const broker = d.customer.kind === "known" ? (d.customer.broker ?? null) : null;
  if (!broker) return null;
  const to = d.staffUserId ?? defaultAssignee(data, d).userId;
  return to === broker.userId ? broker : null;
}

/** The group size typed for the slot, or null. */
export function slotGuests(d: Pick<ComposerDraft, "slot">): number | null {
  const n = Number.parseInt(d.slot.guests, 10);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

/** Guests on a boat: its own count with more than one boat, else the slot's. */
function boatGuests(d: ComposerDraft, b: BoatDraft): number | null {
  const own = Number.parseInt(b.guests, 10);
  if (d.boats.length > 1 && Number.isFinite(own) && own >= 1) return own;
  return slotGuests(d);
}

/** The boats that can be priced: a day and a group are set. */
export function readyBoats(
  d: ComposerDraft
): { boat: BoatDraft; startsAt: Date; endsAt: Date; guests: number }[] {
  if (!d.slot.date) return [];
  return d.boats.flatMap((b) => {
    const guests = boatGuests(d, b);
    if (guests === null) return [];
    const w = slotWindow(
      d.slot.date as LocalDate,
      d.slot.startMinute,
      d.slot.length,
      b.boat.timezone
    );
    return [{ boat: b, startsAt: w.startsAt, endsAt: w.endsAt, guests }];
  });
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
      canSetOwnerPay && b.ownerPay.trim() !== ""
        ? (inputToCents(b.ownerPay) ?? undefined)
        : undefined,
  };
}

/** The add-ons, all on the first boat, as previewPrice and createTrip take them. */
function addOnSpec(d: ComposerDraft) {
  return d.addOns.map((a) => ({
    boatIndex: 0,
    addOnId: a.addOnId,
    label: a.label.trim() || undefined,
    quantity: Number.parseInt(a.quantity, 10) || 1,
    unitCents: blankToUndefined(a.unit),
  }));
}

function otherSpec(d: ComposerDraft) {
  return d.other
    .filter((o) => o.label.trim() !== "" || o.amount.trim() !== "")
    .map((o) => ({ label: o.label.trim() || "Other", cents: inputToCents(o.amount) ?? 0 }));
}

/** The code as it's sent: undefined for none. */
const codeSpec = (d: ComposerDraft): string | undefined => d.code.trim() || undefined;

/**
 * What previewPrice reads: the boats that can be priced, and the price
 * choices. A code goes with who it's for (the guest on file, or the email and
 * phone typed, who may be on file too) and who the trip goes to
 * (`assigneeId`), since both decide whether it works.
 */
export function previewInput(d: ComposerDraft, canSetOwnerPay: boolean, assigneeId: string) {
  const ready = readyBoats(d);
  const offerCode = codeSpec(d);
  return {
    source: d.source,
    boats: ready.map((r) => ({
      boatId: r.boat.boat.id,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      guestCount: r.guests,
      ...boatPrice(r.boat, canSetOwnerPay),
    })),
    addOns: ready.length > 0 ? addOnSpec(d) : [],
    ...(offerCode && {
      offerCode,
      ...(d.customer.kind === "known"
        ? { customerId: d.customer.id }
        : { contact: { email: d.customer.email.trim(), phone: d.customer.phone.trim() } }),
      staffUserId: assigneeId,
    }),
    discountCents: blankToUndefined(d.discount),
    other: otherSpec(d),
  };
}

/** How Save trip saves: priced or not, the quote sent or not. */
interface TripSaveChoices {
  canSetOwnerPay: boolean;
  /** False saves the trip unpriced (no boat has a price yet): staff price it on its page. */
  priced: boolean;
  send: { email: boolean; sms: boolean; holdHours: number } | null;
  /** "I already have the owner's OK" (PORTALS 7.2.2): the quote goes now, the OK recorded. */
  ownerOk?: { via: StaffAnswerVia; note: string } | null;
  acknowledgeWarnings: boolean;
}

/**
 * What Save trip sends, from the draft as it is: the lead's trip
 * (convertInquiry's input) or a new one with its guest (createTrip's).
 * Assigned to left alone sends null, the server's default.
 */
export function saveTripInput(d: ComposerDraft, inquiryId: string | null, o: TripSaveChoices) {
  const trip = tripInput(d, o);
  return inquiryId === null ? { customer: customerInput(d), ...trip } : { inquiryId, trip };
}

/** createTrip's input without the customer (convertInquiry's `trip`). */
export function tripInput(d: ComposerDraft, o: TripSaveChoices) {
  const ready = readyBoats(d);
  return {
    boats: ready.map((r) => ({
      boatId: r.boat.boat.id,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      guestCount: r.guests,
      pickupLocation: r.boat.pickup,
    })),
    source: d.source,
    staffUserId: d.staffUserId,
    occasion: d.occasion,
    guestNotes: d.guestNotes,
    staffNotes: d.staffNotes,
    price: o.priced
      ? {
          boats: ready.map((r, boatIndex) => ({
            boatIndex,
            ...boatPrice(r.boat, o.canSetOwnerPay),
          })),
          addOns: addOnSpec(d).map((a) => ({ ...a, tripBoatId: null })),
          offerCode: codeSpec(d),
          discountCents: blankToUndefined(d.discount),
          other: otherSpec(d),
          acknowledgeWarnings: o.acknowledgeWarnings,
        }
      : undefined,
    send: o.send,
    ownerOk:
      o.send && o.ownerOk ? { via: o.ownerOk.via, note: o.ownerOk.note.trim() || null } : null,
    acknowledgeWarnings: o.acknowledgeWarnings,
  };
}

/** Anything priced besides the charters: add-ons, other lines, a code, a discount. */
export function hasExtras(d: ComposerDraft): boolean {
  return (
    d.addOns.length > 0 ||
    d.other.length > 0 ||
    codeSpec(d) !== undefined ||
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

/** The guest's name and an email or phone are there (or they're on file). */
export function customerReady(d: ComposerDraft): boolean {
  return (
    d.customer.kind === "known" ||
    (d.customer.name.trim() !== "" &&
      (d.customer.email.trim() !== "" || d.customer.phone.trim() !== ""))
  );
}

/** "Save lead" with no boat yet: saveLead's input (PORTALS 6.1 a, 9.4). */
export function leadInput(d: ComposerDraft) {
  return {
    customer: customerInput(d),
    source: d.source,
    preferredDate: d.slot.date || null,
    durationHours: d.slot.length === "day" ? null : d.slot.length,
    durationDays: d.slot.length === "day" ? 1 : null,
    guestCount: slotGuests(d),
    regionId: d.slot.regionId,
    occasion: d.occasion.trim() || null,
    message: d.guestNotes.trim() || null,
    staffUserId: d.staffUserId,
  };
}

/** One line of "Where it goes". */
export interface WhereLine {
  key: string;
  label: string;
  detail: string | null;
  amountCents: number | null;
}

export interface WhereItGoes {
  /** Owner gets, per boat; null pay when it isn't known yet (no net, nothing typed). */
  owners: WhereLine[];
  captain: WhereLine | null;
  costs: WhereLine[];
  /** Null until every boat's owner pay is known. */
  economics: DraftEconomics | null;
}

/**
 * "Where it goes" for admins (PORTALS 9.4): owner pay per boat (typed, else
 * the rate's net; none on a KOS fleet boat), the captain estimate per boat,
 * add-on costs, then KOS keeps, its share, the amber line and the commission
 * at the rate of the broker it goes to (tripBroker), all from tripEconomics
 * (draftEconomics).
 */
export function whereItGoes(
  d: ComposerDraft,
  preview: PricePreview,
  o: { captainEstimateCents: number | null; brokerRateBps: number | null }
): WhereItGoes {
  const ready = readyBoats(d);
  const owners: WhereLine[] = preview.boats.map((pb) => {
    const draft = ready[pb.index]?.boat;
    const typed = draft ? inputToCents(draft.ownerPay) : null;
    const pay = pb.ownerIsHouse ? 0 : (typed ?? pb.rateOwnerPayCents);
    const name = draft?.boat.ownerName ?? (pb.ownerIsHouse ? "KOS fleet" : null);
    return {
      key: `owner-${pb.index}`,
      label: "Owner gets",
      detail:
        [name, preview.boats.length > 1 ? pb.boatName : null].filter(Boolean).join(" · ") || null,
      amountCents: pay,
    };
  });
  const captainEach = o.captainEstimateCents;
  const captain =
    captainEach !== null && captainEach > 0
      ? {
          key: "captain",
          label: "Captain (est.)",
          detail: preview.boats.length > 1 ? `${preview.boats.length} boats` : null,
          amountCents: captainEach * preview.boats.length,
        }
      : null;
  const costs: WhereLine[] = preview.lines
    .filter((l) => (l.kosCostCents ?? 0) > 0)
    .map((l, i) => ({
      key: `cost-${i}`,
      label: `${l.label} cost`,
      detail: null,
      amountCents: l.kosCostCents,
    }));
  const known = owners.every((line) => line.amountCents !== null);
  const economics = known
    ? draftEconomics({
        lines: preview.lines.map((l) => ({
          kind: l.kind,
          amountCents: l.amountCents,
          kosCostCents: l.kosCostCents,
        })),
        boats: preview.boats.map((pb, i) => ({
          ownerIsHouse: pb.ownerIsHouse,
          ownerPayCents: owners[i].amountCents,
          captainCostCents: captainEach,
        })),
        serviceFeeBps: preview.serviceFeeBps,
        brokerRateBps: o.brokerRateBps,
      })
    : null;
  return { owners, captain, costs, economics };
}

type SaveKind = "lead" | "quote" | "none";

/** The owners asked with the quote (every owner's boat, not KOS fleet), as staff say them. */
export function ownersToAsk(preview: Pick<PricePreview, "boats"> | null): string[] {
  return [
    ...new Set((preview?.boats ?? []).filter((b) => !b.ownerIsHouse).map((b) => b.ownerLabel)),
  ];
}

/**
 * The gold button's words for a quote (PORTALS 9.4): "Ask Bayview and send"
 * when an owner is asked with it, else "Send the quote", as it is once "I
 * already have the owner's OK" is ticked.
 */
export function sendLabel(
  preview: Pick<PricePreview, "boats"> | null,
  haveOwnersOk: boolean
): string {
  const owners = ownersToAsk(preview);
  if (haveOwnersOk || owners.length === 0) return "Send the quote";
  return `Ask ${owners.length === 1 ? owners[0] : "the owners"} and send`;
}

/**
 * What the gold button does (PORTALS 9.4): "Save lead" with no boat yet
 * (not when the trip comes from a lead already), else send the quote
 * (sendLabel's words: asking the owner with it).
 */
export function saveKind(d: ComposerDraft, converting: boolean): SaveKind {
  if (d.boats.length > 0) return "quote";
  return converting ? "none" : "lead";
}

/**
 * The page's slot params over the door's prefill (PORTALS 3.4): ?start= (the
 * moment the trip starts), with ?length= ("4" or "day") and ?guests=. With
 * no ?length=, a lead's own length; a start with neither keeps four hours,
 * and a length alone applies to the prefilled start.
 */
export function withSlotParams(
  data: ComposerVM,
  p: { start: Date | null; length: SlotLength | null; guests: number | null }
): ComposerVM {
  const timezone = data.prefill.boat?.timezone ?? DEFAULT_TIMEZONE;
  // The lead's own length, when the page doesn't give one.
  const leadHours = data.inquiry?.durationHours ?? null;
  const length =
    p.length ??
    (leadHours !== null && Number.isInteger(leadHours) && leadHours >= 1 && leadHours <= 23
      ? leadHours
      : null);
  const start = p.start ?? (length !== null ? data.prefill.startsAt : null);
  const window = start
    ? slotWindow(
        localDate(start, timezone),
        minutesAfterLocalMidnight(start, timezone),
        length ?? DEFAULT_SLOT_LENGTH,
        timezone
      )
    : { startsAt: data.prefill.startsAt, endsAt: data.prefill.endsAt };
  return {
    ...data,
    prefill: { ...data.prefill, ...window, guestCount: p.guests ?? data.prefill.guestCount },
  };
}
