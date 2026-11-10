import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/database/client";
import {
  gridDays,
  gridReadRange,
  type GridItem,
} from "@/features/availability/domain/fleet-calendar";
import {
  getExternalCalendar,
  listExternalCalendars as readExternalCalendars,
} from "@/features/availability/queries/imported-events.reads";
import { wrongDoorPath } from "@/features/auth/landing";
import type { ExternalCalendarRow } from "@/features/boats/boat-calendar.types";
import { endOfLocalDay, type LocalDate } from "@/shared/domain/local-time";
import { getBoatCalendarFacts, listBusy } from "@/features/availability/queries/busy-time.reads";
import * as availabilityUseCases from "@/features/availability/use-cases";
import { getRates } from "@/features/boats/queries/boat-rates.reads";
import * as boatUseCases from "@/features/boats/use-cases";
import {
  assertMyOwnerRole,
  endOwnerView,
  getMyOwnerContext,
  isViewingAsOwner,
  startOwnerView,
} from "@/features/owner-accounts/owner-access";
import type { TemplateData } from "@/features/messaging/templates";
import { ownerMonthStatement } from "@/features/jobs/jobs/statement-rows";
import type { PayoutLine } from "@/features/owner-payouts/payout.types";
import { payoutLines } from "@/features/owner-payouts/queries/payouts.reads";
import { listCalendar, listOwnerTripBoats } from "@/features/trips/queries/trip-views.reads";
import { BLOCK_KINDS, type BlockKind } from "@/shared/domain/values";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { requireAuth, type AppSession } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { ownerCharterStatus, ownerPayState } from "./owner-presentation";
import { boatTitles, getOwnerBoat, listOwnerBoats } from "./queries/owner-boats.reads";
import { ownerBoatProblems, type OwnerBoatProblems } from "./queries/owner-attention.reads";
import { droppedOwnerTripBoats, paidToOwnerByTripBoat } from "./queries/owner-charters.reads";
import type {
  OwnerBoat,
  OwnerBoatDetail,
  OwnerCharter,
  OwnerCharterAnswer,
  OwnerView,
} from "./owner.types";
import {
  blockMyDatesSchema,
  connectMyCalendarSchema,
  myChartersSchema,
  myListingSchema,
  reportProblemByLinkSchema,
  reportProblemSchema,
  setMyBoatApprovalSchema,
  setMyNetRatesSchema,
  statementMonthSchema,
} from "./owner.validation";
import * as ownerUseCases from "./use-cases";
import type { OutlookBusy } from "./owner-insights";
import { ownerAnswerState, ownerOnCharter } from "@/features/trips/domain/owner-ask";
import type { OwnerCharterView } from "@/features/trips/owner-answer.types";
import { ownerCharterView } from "@/features/trips/owner-charter-view";
import {
  getOwnerAskFact,
  getOwnerAskFacts,
  listOwnerRequests,
} from "@/features/trips/queries/owner-asks.reads";
import { getUserName } from "@/features/trips/queries/trips.reads";
import { answerInPortalSchema } from "@/features/trips/trip.validation";
import * as tripUseCases from "@/features/trips/use-cases";

/**
 * The owner portal's doors: one owner's fleet, charters, blocks and net
 * rates. The owner comes from the session (one the person belongs to, never
 * one from the URL). Per trip, Owners and Managers see the date, time, boat,
 * guest count and occasion, and on charters they're part of the guest's
 * name, email and phone and the price KOS charged (A2). Managers get no
 * owner pay, payouts or earnings (rule 11.5).
 */

/**
 * The portal's pages: someone in an owner account, or an admin in "Open as
 * owner" (PORTALS 9.7). Everyone else goes to their own area (wrongDoorPath);
 * proxy.ts and requireAuth handle sign-in.
 */
export async function requireOwnerPortal(): Promise<AppSession> {
  const session = await requireAuth();
  if (session.user.isOwner || (await isViewingAsOwner())) return session;
  redirect(wrongDoorPath(session.user, "/owner"));
}

/** Which owner the portal shows, and what this person may see of it. */
export async function getMyOwnerView(): Promise<OwnerView> {
  const { current, memberships, canSeeMoney, viewOnly } = await getMyOwnerContext();
  return {
    accountId: current.accountId,
    accountName: current.accountName,
    role: current.role,
    canSeeMoney,
    memberships,
    viewOnly,
  };
}

/**
 * "Open as owner" on the owner face (PORTALS 9.7): admins only. The portal
 * then shows that owner as its Owner sees it, and refuses every write.
 */
export async function openAsOwner(accountId: string): Promise<void> {
  await startOwnerView(accountId);
}

/** Back to admin from "Open as owner": the owner face it came from, or the owners list. */
export async function exitOwnerView(): Promise<string> {
  const accountId = await endOwnerView();
  return accountId ? `/admin/people/owners/${accountId}` : "/admin/people?role=owner";
}

export async function getMyBoats(): Promise<OwnerBoat[]> {
  const { current } = await getMyOwnerContext();
  return listOwnerBoats(db, current.accountId);
}

/**
 * Needs attention's boat problems (PORTALS 4.1): calendars that stopped
 * syncing, for everyone on the account; rates with no net only for the Owner
 * role, who sees and sets nets (a Manager gets none).
 */
export async function getMyBoatProblems(): Promise<OwnerBoatProblems[]> {
  const { current, canSeeMoney } = await getMyOwnerContext();
  if (current.isHouse) return [];
  const problems = await ownerBoatProblems(db, current.accountId);
  return problems
    .map((p) => (canSeeMoney ? p : { ...p, ratesWithoutNet: [] }))
    .filter((p) => p.ratesWithoutNet.length > 0 || p.brokenCalendars.length > 0);
}

/** How far ahead the boat page lists blocks. */
const BLOCKS_AHEAD_MS = 2 * 365 * 86_400_000;

const isBlockKind = (kind: string): kind is BlockKind =>
  (BLOCK_KINDS as readonly string[]).includes(kind);

/** One of the owner's boats, with its rates and blocks; anyone else's boat id is a miss. */
async function readMyBoat(boatId: string): Promise<OwnerBoatDetail | null> {
  const { current, canSeeMoney } = await getMyOwnerContext();
  if (!isUuid(boatId)) return null;
  const boat = await getOwnerBoat(db, current.accountId, boatId);
  if (!boat) return null;
  // Turned-off lengths too: the panel shows them as off, and doesn't offer them as new.
  const rates = await getRates(db, boatId, { includeInactive: true });
  const now = new Date();
  const busy = await listBusy(db, [boatId], {
    from: now,
    to: new Date(now.getTime() + BLOCKS_AHEAD_MS),
  });
  // Blocks that haven't ended; createdByOwnerSide says whether the owner side may lift one.
  const blocks = busy.flatMap((b) =>
    isBlockKind(b.kind) && b.endsAt.getTime() > now.getTime() ? [{ ...b, kind: b.kind }] : []
  );
  return {
    ...boat,
    rates: rates.map((r) => ({
      id: r.id,
      unit: r.unit,
      quantity: r.quantity,
      label: r.label,
      ownerNetCents: canSeeMoney ? r.ownerNetCents : null,
      isActive: r.isActive,
    })),
    blocks: blocks.map((b) => ({
      id: b.id,
      kind: b.kind,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      note: b.note,
      canRemove: b.createdByOwnerSide,
    })),
  };
}

/** One read per request: the page and its tab title share it. */
export const getMyBoat = cache(readMyBoat);

/**
 * The owner's booked, completed and cancelled charters, optionally for one
 * of their boats (`raw`: { boatId }). A charter stays with the owner who had
 * the boat at the time (rule 11.8). For the Owner role, a boat staff dropped
 * from a trip shows as cancelled while it still carries owner pay or payouts
 * (rule 7.5: its share is handled like a cancellation), and "paid" counts
 * only what reached this owner, not a previous owner of the boat.
 */
export async function getMyCharters(raw?: unknown): Promise<OwnerCharter[]> {
  const { current, canSeeMoney } = await getMyOwnerContext();
  const input = parseOrThrow(myChartersSchema, raw ?? {});
  const [kept, dropped] = await Promise.all([
    listOwnerTripBoats(db, [current.accountId], { role: current.role, boatId: input.boatId }),
    canSeeMoney
      ? droppedOwnerTripBoats(db, current.accountId, { boatId: input.boatId })
      : Promise.resolve([]),
  ]);
  const keptIds = new Set(kept.map((r) => r.tripBoatId));
  const droppedIds = new Set(dropped.map((r) => r.tripBoatId).filter((id) => !keptIds.has(id)));
  const rows = [...kept, ...dropped.filter((r) => droppedIds.has(r.tripBoatId))].sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime()
  );
  if (rows.length === 0) return [];
  const now = new Date();
  const ids = rows.map((r) => r.tripBoatId);
  let lines = new Map<string, PayoutLine>();
  let paidToYou = new Map<string, number>();
  if (canSeeMoney) {
    const [all, paid] = await Promise.all([
      payoutLines(db, { tripBoatIds: ids }, now),
      paidToOwnerByTripBoat(db, current.accountId, ids),
    ]);
    lines = new Map(all.map((l) => [l.tripBoatId, l]));
    paidToYou = paid;
  }
  const titles = await boatTitles(
    db,
    rows.map((r) => r.boatId)
  );

  const charters: OwnerCharter[] = [];
  for (const r of rows) {
    const status = droppedIds.has(r.tripBoatId)
      ? "CANCELLED"
      : ownerCharterStatus(r.stage, r.answer);
    if (!status) continue;
    const line = lines.get(r.tripBoatId);
    const position = line?.position ?? r.payout;
    const paidToYouCents = paidToYou.get(r.tripBoatId) ?? 0;
    const payState = canSeeMoney
      ? ownerPayState({ hold: line?.hold ?? null, position, endsAt: r.endsAt, paidToYouCents }, now)
      : null;
    charters.push({
      id: r.tripBoatId,
      tripRef: r.tripRef,
      boatId: r.boatId,
      boatName: titles.get(r.boatId) ?? r.boatName,
      timezone: r.timezone,
      stage: r.stage,
      status,
      confirmed: status === "BOOKED" && r.stage === "CONFIRMED",
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      guestName: r.guestName,
      guests: r.guestCount,
      occasion: r.occasion,
      payoutCents: canSeeMoney && payState !== "DECIDING" ? r.ownerPayCents : null,
      paidOutCents: canSeeMoney ? paidToYouCents : 0,
      heldCents: canSeeMoney ? (position ? position.heldCents + position.pendingCents : 0) : 0,
      payState,
      answer: {
        state: ownerAnswerState(
          {
            ownerAnswerDueAt: r.answer?.dueAt ?? null,
            ownerConfirmedAt: r.answer?.confirmedAt ?? null,
            ownerDeclinedAt: r.answer?.declinedAt ?? null,
          },
          now
        ),
        askedAt: r.answer?.askedAt ?? null,
        dueAt: r.answer?.dueAt ?? null,
        answeredAt: r.answer?.confirmedAt ?? r.answer?.declinedAt ?? null,
        via: r.answer?.via ?? null,
        declineReason: (r.answer?.declineReason as OwnerCharterAnswer["declineReason"]) ?? null,
      },
    });
  }
  return charters;
}

/**
 * Blocks dates on one of the owner's boats: Using it, Maintenance or Blocked
 * (the block sheet works out the moments on the boat's clock). Owners and
 * managers alike (rule 11.5). A block over a trip or another block is refused.
 */
export async function blockMyDates(raw: unknown): Promise<{ blockId: string }> {
  const ctx = await getMyOwnerContext();
  const input = parseOrThrow(blockMyDatesSchema, raw);
  const boat = await myBoatFacts(ctx.current.accountId, input.boatId);
  return runUseCase(
    availabilityUseCases.addBlock,
    {
      boatId: boat.boatId,
      kind: input.kind,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      note: input.note ?? null,
    },
    ctx.actor
  );
}

/**
 * Lifts a block. Owners remove only the blocks their own people made: one
 * the KOS team set stays until the team lifts it (removeBlock checks).
 */
export async function unblockMyDates(blockId: string): Promise<void> {
  const ctx = await getMyOwnerContext();
  if (!isUuid(blockId)) throw new AccessDenied("That block isn't there.", 404);
  await runUseCase(availabilityUseCases.removeBlock, { blockId }, ctx.actor);
}

/**
 * The owner's nets for their boat's lengths (rule 3.4): the Owner role only.
 * New nets apply to new trips; the team is told so they can check the margin.
 * A length KOS turned off stays off: ownerSetNetRates refuses it with a way
 * forward.
 */
export async function setMyNetRates(raw: unknown): Promise<{ staffNotified: boolean }> {
  const ctx = await assertMyOwnerRole();
  const input = parseOrThrow(setMyNetRatesSchema, raw);
  const boat = await getOwnerBoat(db, ctx.current.accountId, input.boatId);
  if (!boat) throw new AccessDenied("That boat isn't one of yours.", 404);
  return runUseCase(boatUseCases.ownerSetNetRates, input, ctx.actor);
}

// ── Owner confirmation (PORTALS 7, 9.10–9.11) ──

/**
 * The view of one charter for whoever is looking: pay for the Owner role
 * only (4.3); the guest's contact and price once the owner is part of the
 * charter (ownerOnCharter, A2).
 */
async function charterViewFor(
  f: NonNullable<Awaited<ReturnType<typeof getOwnerAskFact>>>,
  seesPay: boolean,
  now: Date
): Promise<OwnerCharterView> {
  const [captainName, answeredBy, titles] = await Promise.all([
    f.captainUserId ? getUserName(db, f.captainUserId) : null,
    f.ownerConfirmedByUserId ? getUserName(db, f.ownerConfirmedByUserId) : null,
    boatTitles(db, [f.boatId]),
  ]);
  const view = ownerCharterView(f, {
    now,
    seesPay,
    seesGuest: ownerOnCharter(f),
    captainName,
    answeredBy,
  });
  // The boat by its public title, as My boats, Charters and Earnings name it.
  return { ...view, boatName: titles.get(f.boatId) ?? view.boatName };
}

/**
 * Waiting on you (Overview) and Charters > Requests: the asks waiting on the
 * owner being looked at, soonest first. Owners and managers alike; only
 * Owners see what they'd earn.
 */
export async function getMyRequests(): Promise<OwnerCharterView[]> {
  const { current, canSeeMoney } = await getMyOwnerContext();
  const now = new Date();
  const asks = await listOwnerRequests(db, current.accountId, now);
  const views: OwnerCharterView[] = [];
  for (const f of asks) views.push(await charterViewFor(f, canSeeMoney, now));
  return views;
}

/** One charter of the owner being looked at, for its page. Another owner's is "not found". */
async function readMyCharterView(tripBoatId: string): Promise<OwnerCharterView> {
  const { current, canSeeMoney } = await getMyOwnerContext();
  const f = isUuid(tripBoatId) ? await getOwnerAskFact(db, tripBoatId) : null;
  if (!f || f.ownerAccountId !== current.accountId || f.hiddenUntilPaid) {
    throw new AccessDenied("That charter isn't there.", 404);
  }
  return charterViewFor(f, canSeeMoney, new Date());
}

/** One read per request: the page and its tab title share it. */
export const getMyCharterView = cache(readMyCharterView);

/** Yes, I can, or Can't do it, from the portal (answerInPortal). Managers may answer. */
export async function answerMyRequest(raw: unknown): Promise<tripUseCases.AnswerOutcome> {
  const { actor } = await getMyOwnerContext();
  const input = parseOrThrow(answerInPortalSchema, raw);
  return runUseCase(tripUseCases.answerInPortal, input, actor);
}

// ── The owner's boat page (PORTALS 4.2) and the 4-week outlook (9.10) ──

/** One of the owner's boats, by id, or "not found". */
async function myBoatFacts(ownerAccountId: string, boatId: string) {
  const boat = isUuid(boatId) ? await getBoatCalendarFacts(db, boatId) : null;
  if (!boat || boat.ownerAccountId !== ownerAccountId) {
    throw new AccessDenied("That boat isn't one of yours.", 404);
  }
  return boat;
}

const GRID_KINDS = { TRIP: "trip", HOLD: "hold", BLOCK: "block", IMPORTED: "import" } as const;

/**
 * The boat's month for its Calendar tab: trips gold, holds dashed, blocks
 * hatched, imports outlined. A trip or hold carries the guest's name only on
 * a charter this owner is part of (ownerOnCharter, A2): never one of the
 * boat's earlier owner's, nor one they haven't been asked about yet. A trip
 * opens the owner's charter page.
 */
export async function getMyBoatMonth(
  boatId: string,
  month: LocalDate
): Promise<{ days: LocalDate[]; items: GridItem[] }> {
  const { current } = await getMyOwnerContext();
  const boat = await myBoatFacts(current.accountId, boatId);
  const days = gridDays(month, "month");
  const items = await listCalendar(db, gridReadRange(days), { boatIds: [boat.boatId] });
  const notes = new Map(
    (await listBusy(db, [boat.boatId], gridReadRange(days))).map((b) => [b.id, b.note])
  );
  const charters = await getOwnerAskFacts(
    db,
    items.flatMap((i) => (i.tripId ? [i.id] : []))
  );
  const guests = new Map(
    charters
      .filter((f) => f.ownerAccountId === current.accountId && ownerOnCharter(f))
      .map((f) => [f.tripBoatId, f.guestName])
  );
  return {
    days,
    items: items.map((i) => ({
      id: i.id,
      boatId: i.boatId,
      kind: GRID_KINDS[i.kind],
      startsAt: i.startsAt,
      endsAt: i.endsAt,
      tripId: i.tripId,
      tripRef: i.tripRef,
      guestName: i.tripId ? (guests.get(i.id) ?? null) : null,
      busyKind: i.busyKind,
      note: i.kind === "BLOCK" ? (notes.get(i.id) ?? null) : i.kind === "IMPORTED" ? i.label : null,
      clash: false,
      ownerAsked: i.ownerAsked ?? false,
    })),
  };
}

/** What's busy on the owner's boats over the next four weeks (the outlook). */
export async function getMyOutlookBusy(): Promise<OutlookBusy[]> {
  const { current } = await getMyOwnerContext();
  const now = new Date();
  const items = await listCalendar(
    db,
    { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 30 * 86_400_000) },
    { ownerAccountIds: [current.accountId] }
  );
  return items.map((i) => ({
    boatId: i.boatId,
    kind: GRID_KINDS[i.kind],
    startsAt: i.startsAt,
    endsAt: i.endsAt,
  }));
}

/** The boat's connected calendars (Connect a calendar moves from admin-only to owners). */
export async function listMyCalendars(boatId: string): Promise<ExternalCalendarRow[]> {
  const { current } = await getMyOwnerContext();
  const boat = await myBoatFacts(current.accountId, boatId);
  return readExternalCalendars(db, boat.boatId);
}

/** Connects a Boatsetter or GetMyBoat iCal link; its first sync runs right after. */
export async function connectMyCalendar(
  raw: unknown
): Promise<{ calendarId: string; syncError: string | null }> {
  const ctx = await getMyOwnerContext();
  const input = parseOrThrow(connectMyCalendarSchema, raw);
  const boat = await myBoatFacts(ctx.current.accountId, input.boatId);
  const { id } = await runUseCase(
    availabilityUseCases.addExternalCalendar,
    { boatId: boat.boatId, name: input.name, icalUrl: input.icalUrl },
    ctx.actor
  );
  const after = (await readExternalCalendars(db, boat.boatId)).find((c) => c.id === id);
  return { calendarId: id, syncError: after?.lastError ?? null };
}

/** One of the owner's connected calendars, or "not found". */
async function myCalendar(ownerAccountId: string, calendarId: string) {
  const calendar = isUuid(calendarId) ? await getExternalCalendar(db, calendarId) : null;
  if (!calendar) throw new AccessDenied("That calendar isn't there.", 404);
  await myBoatFacts(ownerAccountId, calendar.boatId);
  return calendar;
}

export async function syncMyCalendar(calendarId: string): Promise<{ eventCount: number }> {
  const { current } = await getMyOwnerContext();
  await myCalendar(current.accountId, calendarId);
  const { eventCount } = await availabilityUseCases.syncExternalCalendarFlow(calendarId);
  return { eventCount };
}

export async function setMyCalendarEnabled(calendarId: string, enabled: unknown): Promise<void> {
  const ctx = await getMyOwnerContext();
  await myCalendar(ctx.current.accountId, calendarId);
  await runUseCase(
    availabilityUseCases.setExternalCalendarEnabled,
    { calendarId, enabled: parseOrThrow(z.boolean(), enabled) },
    ctx.actor
  );
}

export async function removeMyCalendar(calendarId: string): Promise<void> {
  const ctx = await getMyOwnerContext();
  await myCalendar(ctx.current.accountId, calendarId);
  await runUseCase(availabilityUseCases.removeExternalCalendar, { calendarId }, ctx.actor);
}

/** "Ask me before each booking", on or off: the Owner role (Rates and rules). */
export async function setMyBoatApproval(raw: unknown): Promise<{ changed: boolean }> {
  const ctx = await assertMyOwnerRole();
  const input = parseOrThrow(setMyBoatApprovalSchema, raw);
  await myBoatFacts(ctx.current.accountId, input.boatId);
  return runUseCase(boatUseCases.ownerSetApproval, input, ctx.actor);
}

/**
 * One listing row from the Listing tab (photos, description, specs,
 * features, insurance), on any of the owner's boats, live at once (rule 3.4).
 * Owners and managers alike.
 */
export async function updateMyBoatListing(
  boatId: string,
  raw: unknown
): Promise<{ changed: boolean }> {
  const ctx = await getMyOwnerContext();
  const boat = await myBoatFacts(ctx.current.accountId, boatId);
  const { insuranceExpiry, ...patch } = parseOrThrow(myListingSchema, raw);
  return runUseCase(
    boatUseCases.ownerUpdateListing,
    {
      boatId: boat.boatId,
      patch: {
        ...patch,
        ...(insuranceExpiry !== undefined
          ? {
              insuranceExpiry:
                insuranceExpiry === null ? null : endOfLocalDay(insuranceExpiry, boat.timezone),
            }
          : {}),
      },
    },
    ctx.actor
  );
}

// ── Earnings' statement download (PORTALS 9.12) ──

/**
 * One month's statement for the owner being looked at: the same statement
 * the 1st's email carries (owner.monthly_statement), for the Owner role. A
 * month that isn't over everywhere yet is refused.
 */
export async function getMyStatement(
  rawMonth: unknown
): Promise<TemplateData["owner.monthly_statement"]> {
  const { current } = await assertMyOwnerRole();
  const month = parseOrThrow(statementMonthSchema, rawMonth);
  const statement = await ownerMonthStatement({
    ownerAccountId: current.accountId,
    ownerName: current.accountName,
    month,
    now: new Date(),
  });
  if (!statement) throw new UserFacingError("That month isn't over yet.");
  return statement;
}

// ── "Problem with this charter? Tell KOS" (PORTALS 9.11) ──

/** From the portal's charter page: Owners and Managers alike. */
export async function reportCharterProblem(raw: unknown): Promise<{ eventId: string }> {
  const ctx = await getMyOwnerContext();
  const input = parseOrThrow(reportProblemSchema, raw);
  return runUseCase(ownerUseCases.reportCharterProblem, input, ctx.actor);
}

const LINK = systemActor("owner-link");

/** From the answer link, /o/[token]: no session, the token is the key. */
export async function reportProblemByLink(
  token: string,
  raw: unknown
): Promise<{ eventId: string }> {
  const input = parseOrThrow(reportProblemByLinkSchema, raw);
  return runUseCase(ownerUseCases.reportProblemByLink, { token: token.trim(), ...input }, LINK);
}
