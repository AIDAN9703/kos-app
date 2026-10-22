import { db } from "@/database/client";
import { buildIcs } from "@/shared/lib/calendar/ics";
import { UserFacingError } from "@/shared/lib/errors";
import { getFeedBusy } from "../queries/busy-time.reads";

/**
 * The ICS export feed for a boat or an owner: busy times only, each labelled "Busy" (rule 10.5).
 *
 * No names, notes or links, and nothing imported (so a feed never echoes a
 * calendar back to its source). Each event keeps its busy_time row's id, so a
 * subscribed calendar updates it in place when a hold becomes a trip. Each
 * ends at busy_until (the real end plus the turnaround), so a platform
 * reading the feed keeps the turnaround free too (rule 10.1). The door has
 * checked the signed token.
 */
export async function buildBusyFeed(
  f: { boatId?: string; ownerAccountId?: string },
  range: { from: Date; to: Date }
): Promise<string> {
  if (!f.boatId && !f.ownerAccountId) {
    throw new UserFacingError("A calendar feed is for a boat or an owner.");
  }
  const rows = await getFeedBusy(db, {
    boatId: f.boatId,
    ownerAccountId: f.ownerAccountId,
    from: range.from,
    to: range.to,
  });
  return buildIcs(
    rows.map((r) => ({
      uid: `busy-${r.id}@kosyachts`,
      start: r.startsAt,
      end: r.busyUntil,
      summary: "Busy",
      status: "CONFIRMED" as const,
    })),
    f.boatId ? "KOS Yachts — Boat schedule" : "KOS Yachts — Owner schedule"
  );
}
