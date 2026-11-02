import type { InquiryStatus, TripStage } from "@/shared/domain/values";

/**
 * Trips' lanes (PORTALS 9.2), from the first message to Done. Open is every
 * lane still being worked; the others are one stage of the deal each. The
 * pills count trips: leads sit in their own table over the trips (the open
 * ones, or the closed ones on the Closed lane), so a lead's lane only says
 * which of the two it is. Pure and client-safe.
 */

export const LANES = ["open", "new", "quoted", "booked", "done", "closed"] as const;
export type Lane = (typeof LANES)[number];

/** The lane a single lead or trip sits in (Open is a group of these). */
export type ItemLane = Exclude<Lane, "open">;

export const OPEN_LANES: readonly ItemLane[] = ["new", "quoted", "booked"];

export const LANE_LABELS: Record<Lane, string> = {
  open: "Open",
  new: "New",
  quoted: "Quoted",
  booked: "Booked",
  done: "Done",
  closed: "Closed",
};

/** One sentence when a lane has nothing in it (9.2, States). */
export const LANE_EMPTY: Record<Lane, string> = {
  open: "Nothing open.",
  new: "No new trip requests.",
  quoted: "Nothing quoted.",
  booked: "Nothing booked.",
  done: "Nothing done yet.",
  closed: "Nothing closed.",
};

/**
 * A lead's lane: New and Replied are New, Closed is Closed. A converted lead
 * isn't in the list (its trip is), so it has none.
 */
export function leadLane(status: InquiryStatus): ItemLane | null {
  if (status === "NEW" || status === "REPLIED") return "new";
  if (status === "CLOSED") return "closed";
  return null;
}

/** A trip's lane: Requested is New, Reserved and Confirmed are Booked, Lost and Cancelled are Closed. */
export function tripLane(stage: TripStage): ItemLane {
  switch (stage) {
    case "REQUESTED":
      return "new";
    case "QUOTED":
      return "quoted";
    case "RESERVED":
    case "CONFIRMED":
      return "booked";
    case "COMPLETED":
      return "done";
    case "LOST":
    case "CANCELLED":
      return "closed";
  }
}

export function isOpenLane(lane: ItemLane): boolean {
  return OPEN_LANES.includes(lane);
}

/** Whether an item in `itemLane` shows under the `lane` pill. */
export function inLane(itemLane: ItemLane, lane: Lane): boolean {
  return lane === "open" ? isOpenLane(itemLane) : itemLane === lane;
}

/** How many items each pill holds. */
export function laneCounts(items: readonly { lane: ItemLane }[]): Record<Lane, number> {
  const counts: Record<Lane, number> = { open: 0, new: 0, quoted: 0, booked: 0, done: 0, closed: 0 };
  for (const item of items) {
    counts[item.lane] += 1;
    if (isOpenLane(item.lane)) counts.open += 1;
  }
  return counts;
}

/**
 * The lane the list shows. With no lane picked, it's Open; a search with no
 * lane picked looks across every lane (9.2: so there's no All pill).
 */
export function effectiveLane(lane: Lane | null, searching: boolean): Lane | "all" {
  if (lane !== null) return lane;
  return searching ? "all" : "open";
}
