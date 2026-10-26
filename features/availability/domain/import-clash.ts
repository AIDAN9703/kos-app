import type { CalendarItem } from "@/features/trips/board.types";

/**
 * Which calendar items clash with an imported event (pure): the imported
 * events themselves (matched by boat and time), and the trips and holds
 * whose time, turnaround included, they overlap. A completed trip never
 * clashes. The Calendar grid and the boat page's calendar feed use it.
 */
export function clashingItemIds(data: {
  trips: readonly CalendarItem[];
  /** The trips' busy rows: a trip boat's padded end (busy_until). */
  busy: readonly { tripBoatId: string | null; busyUntil: Date }[];
  /** The imported events that overlap a trip's time (findImportClashes). */
  imports: readonly { boatId: string; startsAt: Date; endsAt: Date }[];
}): Set<string> {
  const out = new Set<string>();
  if (data.imports.length === 0) return out;
  const busyUntil = new Map(
    data.busy
      .filter((b) => b.tripBoatId !== null)
      .map((b) => [b.tripBoatId as string, b.busyUntil.getTime()])
  );
  for (const item of data.trips) {
    if (item.kind === "IMPORTED") {
      const hit = data.imports.some(
        (c) =>
          c.boatId === item.boatId &&
          c.startsAt.getTime() === item.startsAt.getTime() &&
          c.endsAt.getTime() === item.endsAt.getTime()
      );
      if (hit) out.add(item.id);
      continue;
    }
    if (item.kind !== "TRIP" && item.kind !== "HOLD") continue;
    if (item.stage === "COMPLETED") continue;
    const until = busyUntil.get(item.id) ?? item.endsAt.getTime();
    const hit = data.imports.some(
      (c) =>
        c.boatId === item.boatId &&
        c.startsAt.getTime() < until &&
        c.endsAt.getTime() > item.startsAt.getTime()
    );
    if (hit) out.add(item.id);
  }
  return out;
}
