import { eq, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { boatExternalCalendarEvents, boatExternalCalendars } from "@/database/schema";

/** Rows per INSERT, well under Postgres's 65,535 parameters. */
const INSERT_CHUNK = 1_000;

/**
 * Replaces the calendar's events with this sync's, and stores how many there
 * are now on the calendar. Returns that count.
 */
export async function replaceCalendarEvents(
  tx: Tx,
  calendarId: string,
  boatId: string,
  events: { uid: string | null; summary: string | null; startsAt: Date; endsAt: Date }[]
): Promise<number> {
  await tx
    .delete(boatExternalCalendarEvents)
    .where(eq(boatExternalCalendarEvents.externalCalendarId, calendarId));
  for (let i = 0; i < events.length; i += INSERT_CHUNK) {
    await tx.insert(boatExternalCalendarEvents).values(
      events.slice(i, i + INSERT_CHUNK).map((e) => ({
        externalCalendarId: calendarId,
        boatId,
        uid: e.uid,
        summary: e.summary,
        startTime: e.startsAt,
        endTime: e.endsAt,
      }))
    );
  }
  await tx
    .update(boatExternalCalendars)
    .set({ lastEventCount: events.length, updatedAt: sql`now()` })
    .where(eq(boatExternalCalendars.id, calendarId));
  return events.length;
}

export async function insertExternalCalendar(
  tx: Tx,
  r: { boatId: string; name: string; icalUrl: string }
): Promise<{ id: string }> {
  const [row] = await tx
    .insert(boatExternalCalendars)
    .values({ boatId: r.boatId, name: r.name, icalUrl: r.icalUrl, lastSyncStatus: "PENDING" })
    .returning({ id: boatExternalCalendars.id });
  return row;
}

/**
 * `lastError` records a sync's outcome: null for a success, the message for a
 * failure (the calendar keeps its last good events).
 */
export async function updateExternalCalendar(
  tx: Tx,
  id: string,
  patch: { enabled?: boolean; lastSyncedAt?: Date; lastError?: string | null }
): Promise<void> {
  await tx
    .update(boatExternalCalendars)
    .set({
      ...(patch.enabled !== undefined ? { syncEnabled: patch.enabled } : {}),
      ...(patch.lastSyncedAt !== undefined ? { lastSyncedAt: patch.lastSyncedAt } : {}),
      ...(patch.lastError !== undefined
        ? {
            lastSyncError: patch.lastError === null ? null : patch.lastError.slice(0, 500),
            lastSyncStatus: patch.lastError === null ? ("SUCCESS" as const) : ("ERROR" as const),
          }
        : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(boatExternalCalendars.id, id));
}

/** Removes the calendar; its events cascade. Null when there's no such calendar. */
export async function deleteExternalCalendar(
  tx: Tx,
  id: string
): Promise<{ boatId: string } | null> {
  const [row] = await tx
    .delete(boatExternalCalendars)
    .where(eq(boatExternalCalendars.id, id))
    .returning({ boatId: boatExternalCalendars.boatId });
  return row ?? null;
}

/**
 * Locks the calendar's row (FOR UPDATE), so a sync storing events and staff
 * pausing or removing it take turns. Null when there's no such calendar.
 */
export async function lockExternalCalendar(
  tx: Tx,
  id: string
): Promise<{ id: string; boatId: string; name: string; enabled: boolean } | null> {
  const [row] = await tx
    .select({
      id: boatExternalCalendars.id,
      boatId: boatExternalCalendars.boatId,
      name: boatExternalCalendars.name,
      enabled: boatExternalCalendars.syncEnabled,
    })
    .from(boatExternalCalendars)
    .where(eq(boatExternalCalendars.id, id))
    .for("update");
  return row ?? null;
}
