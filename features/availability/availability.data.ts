import "server-only";

import crypto from "node:crypto";
import { z } from "zod";

import { db } from "@/database/client";
import {
  getBlock,
  listBusy,
  listBusyWindows,
  monthAvailability,
  type DayStatus,
} from "@/features/availability/queries/busy-time.reads";
import {
  getExternalCalendar,
  listExternalCalendars as readExternalCalendars,
} from "@/features/availability/queries/imported-events.reads";
import * as availabilityUseCases from "@/features/availability/use-cases";
import { boatService } from "@/features/boats/boat.service";
import type {
  BoatBlockRow,
  BoatFeedLink,
  ExternalCalendarRow,
} from "@/features/boats/boat-calendar.types";
import type { LocalDate } from "@/shared/domain/local-time";
import { BLOCK_KINDS, type BlockKind } from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import { verifyFeedToken } from "@/shared/lib/calendar/feed-tokens";
import { AccessDenied, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * Availability doors: when boats are free. The public sees busy windows
 * only, never who booked, why a boat is blocked, or what an imported event
 * says. Staff (boat:edit, boat:block) manage blocks and iCal imports. A
 * subscribed calendar app holds a signed feed link.
 */

const DAY_MS = 24 * 3_600_000;
const MAX_WINDOW_DAYS = 62;

// ============================================================================
// PUBLIC
// ============================================================================

/** Each day of the month from today on, on the boat's clock: available, partly taken or busy. */
export async function getMonthCalendar(
  boatId: string,
  month: string | null
): Promise<{ date: LocalDate; status: DayStatus }[]> {
  if (!isUuid(boatId)) throw new AccessDenied("That boat isn't there.", 404);
  if (!month) throw new UserFacingError("Pick a month, like 2026-07.");
  return monthAvailability(db, boatId, month, new Date());
}

const busyWindowsSchema = z
  .object({
    boatId: z.string().uuid(),
    startDate: z.coerce.date({ invalid_type_error: "Pick a start date." }),
    endDate: z.coerce.date({ invalid_type_error: "Pick an end date." }),
  })
  .refine((v) => v.endDate.getTime() > v.startDate.getTime(), {
    message: "The end has to come after the start.",
    path: ["endDate"],
  })
  .refine((v) => v.endDate.getTime() - v.startDate.getTime() <= MAX_WINDOW_DAYS * DAY_MS, {
    message: `Ask for ${MAX_WINDOW_DAYS} days at most.`,
    path: ["endDate"],
  });

/**
 * When the boat is taken in a window (at most two months): busy rows and
 * imported events, padded by the turnaround, merged, with no names. For the
 * booking form's start times.
 */
export async function getBusyWindows(raw: unknown): Promise<{ startsAt: Date; busyUntil: Date }[]> {
  const input = parseOrThrow(busyWindowsSchema, raw);
  return listBusyWindows(db, input.boatId, { from: input.startDate, to: input.endDate }, new Date());
}

// ============================================================================
// BLOCKS (staff with boat:block; owners block through the owner portal)
// ============================================================================

const addBlockSchema = z
  .object({
    boatId: z.string().uuid(),
    kind: z.enum(BLOCK_KINDS),
    startsAt: z.coerce.date({ invalid_type_error: "Pick when the block starts." }),
    endsAt: z.coerce.date({ invalid_type_error: "Pick when the block ends." }),
    note: z.string().trim().max(500, "Keep the note under 500 characters.").nullable().optional(),
  })
  .refine((v) => v.endsAt.getTime() > v.startsAt.getTime(), {
    message: "A block has to end after it starts.",
    path: ["endsAt"],
  });

/** Blocks the boat's dates (padded by its turnaround). A clash with a trip, hold or block is refused. */
export async function addBoatBlock(raw: unknown): Promise<{ blockId: string }> {
  const input = parseOrThrow(addBlockSchema, raw);
  const user = await assertCan({ boat: ["block"] });
  return runUseCase(
    availabilityUseCases.addBlock,
    {
      boatId: input.boatId,
      kind: input.kind,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      note: input.note ?? null,
    },
    staffActor(user)
  );
}

/** Lifts a block. Returns its boat, so the caller can refresh that boat's pages. */
export async function removeBoatBlock(id: string): Promise<{ boatId: string }> {
  const user = await assertCan({ boat: ["block"] });
  if (!isUuid(id)) throw new AccessDenied("That block isn't there.", 404);
  const block = await getBlock(db, id);
  if (!block) throw new AccessDenied("That block isn't there.", 404);
  await runUseCase(availabilityUseCases.removeBlock, { blockId: id }, staffActor(user));
  return { boatId: block.boatId };
}

/** The boat's blocks from today on (the admin boat calendar's list). */
export async function listBoatBlocks(boatId: string): Promise<BoatBlockRow[]> {
  await assertCan({ boat: ["block"] });
  if (!isUuid(boatId)) return [];
  const now = new Date();
  const rows = await listBusy(db, [boatId], {
    from: now,
    to: new Date(now.getTime() + 730 * DAY_MS),
  });
  return rows
    .filter((r) => (BLOCK_KINDS as readonly string[]).includes(r.kind))
    .map((r) => ({
      id: r.id,
      kind: r.kind as BlockKind,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      busyUntil: r.busyUntil,
      note: r.note,
      createdByOwnerSide: r.createdByOwnerSide,
    }));
}

// ============================================================================
// EXTERNAL (iCal) CALENDARS (boat:edit)
// ============================================================================

export async function listExternalCalendars(boatId: string): Promise<ExternalCalendarRow[]> {
  await assertCan({ boat: ["edit"] });
  return isUuid(boatId) ? readExternalCalendars(db, boatId) : [];
}

const addCalendarSchema = z.object({
  boatId: z.string().uuid(),
  name: z.string().trim().min(1, "Give the calendar a name.").max(80, "Keep the name short."),
  icalUrl: z.string().trim().min(1, "Paste the calendar's iCal link.").max(2000),
});

/**
 * Subscribes the boat to an iCal feed. Its first sync runs right after it's
 * saved; the result is the calendar as it stands after that sync, so a bad
 * link shows its error at once (the calendar is kept either way).
 */
export async function addExternalCalendar(
  boatId: string,
  input: { name: string; icalUrl: string }
): Promise<{ calendarId: string; syncError: string | null }> {
  const parsed = parseOrThrow(addCalendarSchema, { boatId, ...input });
  const user = await assertCan({ boat: ["edit"] });
  const { id } = await runUseCase(
    availabilityUseCases.addExternalCalendar,
    { boatId: parsed.boatId, name: parsed.name, icalUrl: parsed.icalUrl },
    staffActor(user)
  );
  const after = (await readExternalCalendars(db, parsed.boatId)).find((c) => c.id === id);
  return { calendarId: id, syncError: after?.lastError ?? null };
}

/** Pulls a calendar's events now. Returns its boat and how many events it has. */
export async function syncExternalCalendarNow(
  calendarId: string
): Promise<{ boatId: string; eventCount: number; clashes: number }> {
  await assertCan({ boat: ["edit"] });
  if (!isUuid(calendarId)) throw new AccessDenied("That calendar isn't there.", 404);
  return availabilityUseCases.syncExternalCalendarFlow(calendarId);
}

/** Pauses a calendar (its events stop counting at once) or resumes it (synced again). Returns its boat. */
export async function setExternalCalendarEnabled(
  calendarId: string,
  enabled: boolean
): Promise<string> {
  const user = await assertCan({ boat: ["edit"] });
  const boatId = await calendarBoat(calendarId);
  await runUseCase(
    availabilityUseCases.setExternalCalendarEnabled,
    { calendarId, enabled: parseOrThrow(z.boolean(), enabled) },
    staffActor(user)
  );
  return boatId;
}

/** Unsubscribes; its imported events go with it. Returns its boat. */
export async function removeExternalCalendar(calendarId: string): Promise<string> {
  const user = await assertCan({ boat: ["edit"] });
  const boatId = await calendarBoat(calendarId);
  await runUseCase(availabilityUseCases.removeExternalCalendar, { calendarId }, staffActor(user));
  return boatId;
}

async function calendarBoat(calendarId: string): Promise<string> {
  const calendar = isUuid(calendarId) ? await getExternalCalendar(db, calendarId) : null;
  if (!calendar) throw new AccessDenied("That calendar isn't there.", 404);
  return calendar.boatId;
}

// ============================================================================
// THE EXPORT FEED (a signed link; busy times only, rule 10.5)
// ============================================================================

const FEED_SECRET_ENV = "CALENDAR_FEED_SECRET";
const FEED_LOOKBACK_DAYS = 60;
const FEED_LOOKAHEAD_DAYS = 365;

type FeedSubject = { kind: "boat"; id: string; version: number } | { kind: "owner"; id: string };

function feedSecret(): string {
  const secret = process.env[FEED_SECRET_ENV];
  if (!secret) throw new Error(`${FEED_SECRET_ENV} is not set: it signs calendar feed links`);
  return secret;
}

/** "b.<boat id>.<feed version>" or "o.<owner account id>". */
function feedMessage(s: FeedSubject): string {
  return s.kind === "boat" ? `b.${s.id}.${s.version}` : `o.${s.id}`;
}

function feedSignature(message: string): string {
  return crypto.createHmac("sha256", feedSecret()).update(message).digest("base64url");
}

/**
 * A feed token: the subject and its signature. A boat's token carries the
 * boat's feed_token_version, so bumping the version retires every link
 * handed out before.
 */
function signFeedToken(s: FeedSubject): string {
  const message = feedMessage(s);
  return `${message}.${feedSignature(message)}`;
}

function readFeedToken(token: string): FeedSubject | null {
  const parts = token.split(".");
  let subject: FeedSubject | null = null;
  if (parts.length === 4 && parts[0] === "b" && isUuid(parts[1]) && /^\d{1,9}$/.test(parts[2])) {
    subject = { kind: "boat", id: parts[1], version: Number(parts[2]) };
  } else if (parts.length === 3 && parts[0] === "o" && isUuid(parts[1])) {
    subject = { kind: "owner", id: parts[1] };
  }
  if (!subject) return null;
  const expected = Buffer.from(feedSignature(feedMessage(subject)));
  const given = Buffer.from(parts[parts.length - 1]);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? subject : null;
}

function feedUrlFor(token: string): string {
  const params = new URLSearchParams({ token });
  return `${getBaseUrl().replace(/\/$/, "")}/api/calendar/feed.ics?${params.toString()}`;
}

/** The boat's feed link for staff to hand out (boat:edit). */
export async function getBoatFeedLink(boatId: string): Promise<BoatFeedLink> {
  await assertCan({ boat: ["edit"] });
  const version = isUuid(boatId) ? await boatService.getFeedTokenVersion(boatId) : null;
  if (version === null) throw new AccessDenied("That boat doesn't exist.", 404);
  if (!process.env[FEED_SECRET_ENV]) {
    return {
      url: null,
      version,
      error: `Add ${FEED_SECRET_ENV} (any long random string) to the environment to make feed links.`,
    };
  }
  return { url: feedUrlFor(signFeedToken({ kind: "boat", id: boatId, version })), version, error: null };
}

/**
 * The ICS feed for a signed link: busy times only, each "Busy", for a boat or
 * an owner account. A boat link from before the version was bumped is
 * refused. Links made before feed versions (`?scope=bookings&boatId=…`, the
 * old HMAC) still work while the boat is on version 1.
 */
export async function getCalendarFeed(
  token: string,
  legacy?: { scope?: string | null; boatId?: string | null; captainId?: string | null }
): Promise<{ ics: string; filename: string }> {
  const now = Date.now();
  const range = {
    from: new Date(now - FEED_LOOKBACK_DAYS * DAY_MS),
    to: new Date(now + FEED_LOOKAHEAD_DAYS * DAY_MS),
  };
  const subject = token ? readFeedToken(token) : null;
  if (subject?.kind === "boat") {
    const version = await boatService.getFeedTokenVersion(subject.id);
    if (version === null || version !== subject.version) {
      throw new AccessDenied("This calendar link was replaced. Ask KOS Yachts for the new one.", 404);
    }
    return { ics: await availabilityUseCases.buildBusyFeed({ boatId: subject.id }, range), filename: "kos-boat.ics" };
  }
  if (subject?.kind === "owner") {
    return {
      ics: await availabilityUseCases.buildBusyFeed({ ownerAccountId: subject.id }, range),
      filename: "kos-owner.ics",
    };
  }

  // A link from before feed versions: the old HMAC over scope and boat.
  const boatId = legacy?.boatId ?? null;
  if (boatId && isUuid(boatId) && !legacy?.captainId && (legacy?.scope ?? "bookings") === "bookings") {
    const valid = verifyFeedToken({ scope: "bookings", boatId }, token);
    const version = valid ? await boatService.getFeedTokenVersion(boatId) : null;
    if (valid && version === 1) {
      return { ics: await availabilityUseCases.buildBusyFeed({ boatId }, range), filename: "kos-boat.ics" };
    }
  }
  throw new AccessDenied("This calendar link isn't valid.", 401);
}
