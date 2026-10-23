import "server-only";

import { db } from "@/database/client";
import { getBoatCalendarFacts, listBusy } from "@/features/availability/queries/busy-time.reads";
import * as availabilityUseCases from "@/features/availability/use-cases";
import { getRates } from "@/features/boats/queries/boat-rates.reads";
import * as boatUseCases from "@/features/boats/use-cases";
import { assertMyOwnerRole, getMyOwnerContext } from "@/features/owner-accounts/owner-access";
import type { PayoutLine } from "@/features/owner-payouts/payout.types";
import { payoutLines } from "@/features/owner-payouts/queries/payouts.reads";
import { listOwnerTripBoats } from "@/features/trips/queries/trip-views.reads";
import { addDays, atLocalMinutes, startOfLocalDay } from "@/shared/domain/local-time";
import { BLOCK_KINDS, type BlockKind } from "@/shared/domain/values";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { ownerCharterStatus, ownerPayState } from "./owner-presentation";
import { boatTitles, getOwnerBoat, listOwnerBoats } from "./queries/owner-boats.reads";
import { droppedOwnerTripBoats, paidToOwnerByTripBoat } from "./queries/owner-charters.reads";
import type { OwnerBoat, OwnerBoatDetail, OwnerCharter, OwnerView } from "./owner.types";
import { blockMyDatesSchema, myChartersSchema, setMyNetRatesSchema } from "./owner.validation";

/**
 * The owner portal's doors: one owner's fleet, charters, blocks and net
 * rates. The owner comes from the session (one the person belongs to, never
 * one from the URL). Per trip owners see date, time, boat, guest count and
 * occasion, never the guest's contact or price (Luke #12). Managers get the
 * same boats and charters with every money figure left out (rule 11.5).
 */

/** Which owner the portal shows, and what this person may see of it. */
export async function getMyOwnerView(): Promise<OwnerView> {
  const { current, memberships, canSeeMoney } = await getMyOwnerContext();
  return {
    accountId: current.accountId,
    accountName: current.accountName,
    role: current.role,
    canSeeMoney,
    memberships,
  };
}

export async function getMyBoats(): Promise<OwnerBoat[]> {
  const { current } = await getMyOwnerContext();
  return listOwnerBoats(db, current.accountId);
}

/** How far ahead the boat page lists blocks. */
const BLOCKS_AHEAD_MS = 2 * 365 * 86_400_000;

const isBlockKind = (kind: string): kind is BlockKind =>
  (BLOCK_KINDS as readonly string[]).includes(kind);

/** One of the owner's boats, with its rates and blocks; anyone else's boat id is a miss. */
export async function getMyBoat(boatId: string): Promise<OwnerBoatDetail | null> {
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
    const status = droppedIds.has(r.tripBoatId) ? "CANCELLED" : ownerCharterStatus(r.stage);
    if (!status) continue;
    const line = lines.get(r.tripBoatId);
    const position = line?.position ?? r.payout;
    const paidToYouCents = paidToYou.get(r.tripBoatId) ?? 0;
    const payState = canSeeMoney
      ? ownerPayState(
          { hold: line?.hold ?? null, position, endsAt: r.endsAt, paidToYouCents },
          now
        )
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
      guests: r.guestCount,
      occasion: r.occasion,
      payoutCents: canSeeMoney && payState !== "DECIDING" ? r.ownerPayCents : null,
      paidOutCents: canSeeMoney ? paidToYouCents : 0,
      heldCents: canSeeMoney ? (position ? position.heldCents + position.pendingCents : 0) : 0,
      payState,
    });
  }
  return charters;
}

/** "HH:mm" → minutes after midnight. */
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * Blocks dates on one of the owner's boats, on the boat's clock: whole days
 * (the last one included), or from one time to another. Owners and managers
 * alike (rule 11.5). A block over a trip or another block is refused.
 */
export async function blockMyDates(raw: unknown): Promise<{ blockId: string }> {
  const ctx = await getMyOwnerContext();
  const input = parseOrThrow(blockMyDatesSchema, raw);
  const boat = await getBoatCalendarFacts(db, input.boatId);
  if (!boat || boat.ownerAccountId !== ctx.current.accountId) {
    throw new AccessDenied("That boat isn't one of yours.", 404);
  }
  const tz = boat.timezone;
  const allDay = input.allDay || !input.fromTime || !input.toTime;
  const startsAt = allDay
    ? startOfLocalDay(input.fromDate, tz)
    : atLocalMinutes(input.fromDate, minutesOf(input.fromTime!), tz);
  const endsAt = allDay
    ? startOfLocalDay(addDays(input.toDate, 1), tz)
    : atLocalMinutes(input.toDate, minutesOf(input.toTime!), tz);
  return runUseCase(
    availabilityUseCases.addBlock,
    { boatId: boat.boatId, kind: input.kind, startsAt, endsAt, note: input.note ?? null },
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
