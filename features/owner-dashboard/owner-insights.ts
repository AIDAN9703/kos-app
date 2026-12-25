import { formatInTimeZone } from "date-fns-tz";
import { rateLength } from "@/features/boats/boat-presentation";
import { insuranceState } from "@/features/boats/domain/boat-page";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import type { RateUnit } from "@/shared/domain/values";
import { charterDayKeys } from "./owner-analytics";
import type { OwnerBoat } from "./owner.types";
import {
  addDays,
  localDate,
  middayUtc,
  teamToday,
  type LocalDate,
} from "@/shared/domain/local-time";

/**
 * What the owner overview says beyond the numbers: what needs the owner,
 * and how the next few weeks look. Pure, like owner-analytics.
 */

export interface AttentionItem {
  id: string;
  /** action: the owner has something to do; warning: time-sensitive. */
  tone: "action" | "warning";
  title: string;
  href: string;
  cta: string;
}

/** A boat's problems beyond the boat itself (owner-attention.reads). */
export interface OwnerBoatProblems {
  boatId: string;
  /** Live rates with no owner net: KOS can't ask about a trip at that length. */
  ratesWithoutNet: { unit: RateUnit; quantity: number }[];
  /** The names of connected calendars that are on and whose last sync failed. */
  brokenCalendars: string[];
}

/** "4 hours", "4 hours and 1 day", "4 hours, 8 hours and 1 day". */
function listWords(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * Needs attention (PORTALS 4.1): problems only, each with the one thing to
 * do about it. `money` (the Owner role only): how they're paid, and a payout
 * their bank returned. `problems`: rates with no net (the door gives them to
 * the Owner role only) and calendars that stopped syncing.
 */
export function attentionItems(
  boats: OwnerBoat[],
  now: Date = new Date(),
  money?: { payoutMethodSet: boolean; payoutFailed: boolean },
  problems: readonly OwnerBoatProblems[] = []
): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (money && !money.payoutMethodSet) {
    items.push({
      id: "payout-method",
      tone: "action",
      title: "Choose how KOS pays you",
      href: "/owner/earnings",
      cta: "Set up direct deposit or Zelle",
    });
  }
  if (money?.payoutFailed) {
    items.push({
      id: "payout-failed",
      tone: "warning",
      title: "Your bank returned a payout",
      href: "/owner/earnings",
      cta: "Update your bank",
    });
  }
  for (const boat of boats) {
    const selfListed = boat.managedBy === "OWNER";
    if (selfListed && boat.listingStatus === "CHANGES_REQUESTED") {
      items.push({
        id: `${boat.id}:changes`,
        tone: "action",
        title: `KOS asked for changes on ${boat.name}`,
        href: `/list-your-boat/${boat.id}`,
        cta: "Review",
      });
    } else if (selfListed && boat.listingStatus === "DRAFT") {
      items.push({
        id: `${boat.id}:draft`,
        tone: "action",
        title: `Finish listing ${boat.name}`,
        href: `/list-your-boat/${boat.id}`,
        cta: "Continue",
      });
    }

    // The boat page's own rule: the last day it covers is covered to its end, on the boat's clock.
    const insurance = insuranceState(boat.insuranceExpiry, now);
    if (boat.insuranceExpiry && (insurance === "soon" || insurance === "ended")) {
      const on = formatBoatLocal(boat.insuranceExpiry, boat.timezone, "MMM d");
      items.push({
        id: `${boat.id}:insurance`,
        tone: "warning",
        title: `${boat.name}'s insurance ${insurance === "ended" ? "ended" : "ends"} ${on}`,
        href: `/owner/boats/${boat.id}?tab=listing#insurance`,
        cta: "Upload the new policy",
      });
    }

    const found = problems.find((p) => p.boatId === boat.id);
    for (const name of found?.brokenCalendars ?? []) {
      items.push({
        id: `${boat.id}:calendar:${name}`,
        tone: "warning",
        title: `${boat.name}'s calendar "${name}" stopped syncing`,
        href: `/owner/boats/${boat.id}?tab=calendar`,
        cta: "Check the link",
      });
    }
    if (found && found.ratesWithoutNet.length > 0) {
      const lengths = found.ratesWithoutNet.map((r) => rateLength(r.unit, r.quantity));
      items.push({
        id: `${boat.id}:nets`,
        tone: "action",
        title: `Set what you earn for ${boat.name}'s ${listWords(lengths)}`,
        href: `/owner/boats/${boat.id}?tab=rates`,
        cta: "Set your rates",
      });
    }
  }
  const order = { warning: 0, action: 1 } as const;
  return items.sort((a, b) => order[a.tone] - order[b.tone]);
}

/** One day's state on the outlook: booked beats held beats blocked. */
export type OutlookState = "booked" | "held" | "blocked";

export interface OutlookDay {
  key: LocalDate;
  /** "M" "T"… */
  weekday: string;
  dayOfMonth: string;
  /** "Nov", on the first day and the 1st of a month. */
  month: string | null;
  weekend: boolean;
  today: boolean;
}

export interface BoatOutlook {
  boatId: string;
  boatName: string;
  image: string | null;
  timezone: string;
  /** Today on the boat's clock: a day before it is over there, never open. */
  today: LocalDate;
  /** Day key → its state; a day missing here is open, or over. */
  states: Partial<Record<string, OutlookState>>;
  openWeekendDays: number;
}

/** Something busy on one of the owner's boats: a booked trip, a held date, a block or an import. */
export interface OutlookBusy {
  boatId: string;
  kind: "trip" | "hold" | "block" | "import";
  startsAt: Date;
  endsAt: Date;
}

const OUTLOOK_DAYS = 28;
const RANK: Record<OutlookState, number> = { booked: 3, held: 2, blocked: 1 };
const STATE_OF: Record<OutlookBusy["kind"], OutlookState> = {
  trip: "booked",
  hold: "held",
  block: "blocked",
  import: "blocked",
};

/**
 * The next four weeks, day by day, per live boat (PORTALS 9.10): booked,
 * held and blocked days, and how many weekend days are still open (the
 * days owners most want filled). Days are the boat's local dates. The weeks
 * start on the earliest today among the boats; for a boat already in the
 * next day, that first day is over.
 */
export function buildOutlook(
  boats: OwnerBoat[],
  busy: OutlookBusy[],
  now: Date = new Date()
): { days: OutlookDay[]; boats: BoatOutlook[]; openWeekendDays: number } {
  const live = boats.filter((b) => b.active);
  const start = live.map((b) => localDate(now, b.timezone)).sort()[0] ?? teamToday(now);
  const days: OutlookDay[] = Array.from({ length: OUTLOOK_DAYS }, (_, i) => {
    const key = addDays(start, i);
    const noon = middayUtc(key);
    const dow = noon.getUTCDay();
    return {
      key,
      weekday: formatInTimeZone(noon, "UTC", "EEEEE"),
      dayOfMonth: String(noon.getUTCDate()),
      month: i === 0 || noon.getUTCDate() === 1 ? formatInTimeZone(noon, "UTC", "MMM") : null,
      weekend: dow === 0 || dow === 5 || dow === 6,
      today: i === 0,
    };
  });

  const rows = live.map((boat) => {
    const today = localDate(now, boat.timezone);
    const states: Partial<Record<string, OutlookState>> = {};
    for (const b of busy) {
      if (b.boatId !== boat.id) continue;
      const state = STATE_OF[b.kind];
      for (const key of charterDayKeys({ ...b, timezone: boat.timezone })) {
        const was = states[key];
        if (!was || RANK[state] > RANK[was]) states[key] = state;
      }
    }
    const openWeekendDays = days.filter(
      (d) => d.weekend && d.key >= today && !states[d.key]
    ).length;
    return {
      boatId: boat.id,
      boatName: boat.name,
      image: boat.mainImage,
      timezone: boat.timezone,
      today,
      states,
      openWeekendDays,
    };
  });
  return { days, boats: rows, openWeekendDays: rows.reduce((s, r) => s + r.openWeekendDays, 0) };
}
