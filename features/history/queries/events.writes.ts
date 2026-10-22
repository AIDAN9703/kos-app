import type { Tx } from "@/database/client";
import { events } from "@/database/schema";
import type { ActorKind } from "@/shared/domain/values";
import type { EventInput } from "../log";

/** Appends one event row and returns its id. Only logEvent (features/history/log.ts) calls it. */
export async function insertEvent(
  tx: Tx,
  e: EventInput & { actorKind: ActorKind; actorUserId: string | null; createdAt: Date }
): Promise<string> {
  const [row] = await tx
    .insert(events)
    .values({
      tripId: e.tripId ?? null,
      tripBoatId: e.tripBoatId ?? null,
      inquiryId: e.inquiryId ?? null,
      customerId: e.customerId ?? null,
      ownerAccountId: e.ownerAccountId ?? null,
      boatId: e.boatId ?? null,
      subjectUserId: e.subjectUserId ?? null,
      type: e.type,
      actorKind: e.actorKind,
      actorUserId: e.actorUserId,
      channel: e.channel ?? null,
      summary: e.summary,
      content: e.content ?? null,
      contactMethod: e.contactMethod ?? null,
      before: e.before ?? null,
      after: e.after ?? null,
      data: e.data ?? null,
      createdAt: e.createdAt,
    })
    .returning({ id: events.id });
  return row.id;
}
