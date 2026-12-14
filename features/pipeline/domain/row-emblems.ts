import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { ownerAskable } from "@/features/trips/domain/owner-ask";
import { ownerJob } from "@/features/trips/domain/owner-job";
import { OPEN_STAGES, type PaymentStatus, type TripStage } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import type { TripBoatNextFacts } from "./next-move";

/**
 * The little round emblems under a trip's number in Trips, as the old board
 * had them (Aidan, 2026-11-02): how it's paid ($), whether it has a captain
 * (an anchor), and an owner's answer on an ask-first boat (a person). Each
 * one's tone and the plain words its tooltip and aria-label say. Pure and
 * client-safe.
 */

export type EmblemTone = "green" | "yellow" | "red" | "sky" | "orange" | "pink";

export type EmblemIcon =
  | "dollar"
  | "clock"
  | "refund"
  | "alert"
  | "anchor"
  | "owner-wait"
  | "owner-yes"
  | "owner-no";

export interface RowEmblem {
  kind: "payment" | "captain" | "owner";
  icon: EmblemIcon;
  tone: EmblemTone;
  /** The red unpaid $: a slash through it. */
  slash: boolean;
  /** "Paid in full", "Deposit paid, $519.95 still owed", "Captain: Aaron Weltz". */
  label: string;
}

/** What the payment emblem reads from the trip's money (TripMoney). */
export interface EmblemMoney {
  totalCents: number;
  paidCents: number;
  refundedCents: number;
  balanceCents: number;
  clearingCents: number;
  status: PaymentStatus;
  overdue: boolean;
  disputed: boolean;
}

/** A boat still on the trip, with its captain's name. */
export type EmblemBoat = TripBoatNextFacts & { captainName: string | null };

const HOUR_MS = 3_600_000;
/** A captain still missing this close to the start is urgent (the old board's 48 hours). */
const CAPTAIN_URGENT_HOURS = 48;
const BOOKED: readonly TripStage[] = ["RESERVED", "CONFIRMED"];

function emblem(
  kind: RowEmblem["kind"],
  icon: EmblemIcon,
  tone: EmblemTone,
  label: string,
  slash = false
): RowEmblem {
  return { kind, icon, tone, slash, label };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * How it's paid, once the trip is priced or money moved (a lost or cancelled
 * trip only when money moved): green paid in full, yellow a deposit or part,
 * red with a slash not paid yet, a sky clock while a payment clears, orange
 * once money went back, was paid twice over, or is disputed.
 */
export function paymentEmblem(stage: TripStage, m: EmblemMoney): RowEmblem | null {
  const closed = stage === "LOST" || stage === "CANCELLED";
  const moved = m.paidCents > 0 || m.refundedCents > 0 || m.clearingCents > 0;
  if (closed ? !moved : m.totalCents <= 0 && !moved) return null;
  const pay = (tone: EmblemTone, label: string, icon: EmblemIcon = "dollar", slash = false) =>
    emblem("payment", icon, tone, label, slash);
  if (m.disputed) return pay("orange", "Payment disputed", "alert");
  if (m.clearingCents > 0) {
    return pay("sky", `Payment clearing, ${formatCents(m.clearingCents)}`, "clock");
  }
  const owed = formatCents(m.balanceCents);
  const still = m.overdue ? `${owed} overdue` : `${owed} still owed`;
  switch (m.status) {
    case "REFUNDED":
      return pay("orange", "Refunded", "refund");
    case "PARTLY_REFUNDED":
      return pay("orange", `Refunded ${formatCents(m.refundedCents)}`, "refund");
    case "OVERPAID":
      return pay(
        "orange",
        `Paid ${formatCents(m.paidCents - m.totalCents)} more than the total`,
        "refund"
      );
    case "PAID":
      return pay("green", "Paid in full");
    case "DEPOSIT_PAID":
      // A closed trip owes nothing more: it says what it kept.
      return pay("yellow", closed ? `Paid ${formatCents(m.paidCents)}` : `Deposit paid, ${still}`);
    case "PARTLY_PAID":
      return pay("yellow", closed ? `Paid ${formatCents(m.paidCents)}` : `Part paid, ${still}`);
    case "UNPAID":
      return pay("red", m.overdue ? "Not paid yet, overdue" : "Not paid yet", "dollar", true);
  }
}

/**
 * The captain on a Reserved or Confirmed trip: green with their name, yellow
 * while a boat still to sail has none, red when that boat sails within 48
 * hours. A trip with more than one boat names the boats still missing one.
 */
export function captainEmblem(
  stage: TripStage,
  boats: readonly EmblemBoat[],
  now: Date
): RowEmblem | null {
  if (!BOOKED.includes(stage) || boats.length === 0) return null;
  const missing = boats.filter((b) => !b.hasCaptain && b.startsAt.getTime() > now.getTime());
  if (missing.length > 0) {
    const soonest = Math.min(...missing.map((b) => b.startsAt.getTime()));
    const urgent = soonest - now.getTime() <= CAPTAIN_URGENT_HOURS * HOUR_MS;
    const on = boats.length > 1 ? ` on ${missing.map((b) => b.boatName).join(", ")}` : "";
    return emblem(
      "captain",
      "anchor",
      urgent ? "red" : "yellow",
      `No captain yet${on}${urgent ? `, the trip starts within ${CAPTAIN_URGENT_HOURS} hours` : ""}`
    );
  }
  // Every boat has one, or the boats without one already sailed.
  if (!boats.some((b) => b.hasCaptain)) return null;
  const names = [...new Set(boats.flatMap((b) => (b.captainName ? [b.captainName] : [])))];
  if (names.length === 0) return emblem("captain", "anchor", "green", "Captain assigned");
  return emblem(
    "captain",
    "anchor",
    "green",
    `${names.length > 1 ? "Captains" : "Captain"}: ${names.join(", ")}`
  );
}

type OwnerState = "waiting" | "yes" | "no" | "taken";

/**
 * An owner's answer on an owner's boat (not KOS fleet, whose owner isn't
 * asked by link) of an open trip, as ownerJob reads it: pink while the owner
 * is waited on, green once they said yes, red after a no (or a late yes that
 * found the date taken). Not asked yet shows nothing: the Next says "Ask {owner} and send".
 * Owners read as the viewer may see them ("the owner" for a broker).
 */
export function ownerEmblem(
  stage: TripStage,
  boats: readonly EmblemBoat[],
  now: Date,
  notConfirmedAlertHours: number
): RowEmblem | null {
  if (!OPEN_STAGES.includes(stage)) return null;
  const states = boats
    .filter(ownerAskable)
    .flatMap((b): { state: OwnerState; who: string; boat: string }[] => {
      const who = ownerShortName(b.ownerName, b.ownerIsHouse);
      const job = ownerJob({ ...b, stage }, now, notConfirmedAlertHours);
      switch (job.kind) {
        case "DECLINED":
          return [{ state: "no", who, boat: b.boatName }];
        case "DATE_TAKEN":
          return [{ state: "taken", who, boat: b.boatName }];
        case "WAITING":
        case "NO_ANSWER":
        case "CALL":
        case "ANSWER":
          return [{ state: "waiting", who, boat: b.boatName }];
        case "NONE":
          return b.ownerOk ? [{ state: "yes", who, boat: b.boatName }] : [];
      }
    });
  if (states.length === 0) return null;
  const many = states.length > 1;
  const no = states.find((s) => s.state === "no" || s.state === "taken");
  if (no) {
    const to = many ? ` to ${no.boat}` : "";
    return emblem(
      "owner",
      "owner-no",
      "red",
      no.state === "taken"
        ? `${capitalize(no.who)} said yes too late${to}: the date was taken`
        : `${capitalize(no.who)} said no${to}`
    );
  }
  const waiting = [...new Set(states.filter((s) => s.state === "waiting").map((s) => s.who))];
  if (waiting.length > 0) {
    return emblem("owner", "owner-wait", "pink", `Waiting on ${waiting.join(" and ")} to say yes`);
  }
  const yes = [...new Set(states.map((s) => s.who))];
  return emblem(
    "owner",
    "owner-yes",
    "green",
    yes.length > 1 ? "The owners said yes" : `${capitalize(yes[0])} said yes`
  );
}

/** A trip row's emblems, left to right: payment, captain, the owner's answer. */
export function tripEmblems(i: {
  stage: TripStage;
  /** Null while the trip's money isn't worked out yet: no payment emblem. */
  money: EmblemMoney | null;
  /** The boats still on the trip. */
  boats: readonly EmblemBoat[];
  now: Date;
  notConfirmedAlertHours: number;
}): RowEmblem[] {
  return [
    i.money && paymentEmblem(i.stage, i.money),
    captainEmblem(i.stage, i.boats, i.now),
    ownerEmblem(i.stage, i.boats, i.now, i.notConfirmedAlertHours),
  ].filter((e): e is RowEmblem => e !== null);
}
