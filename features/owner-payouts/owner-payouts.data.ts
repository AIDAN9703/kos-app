import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { assertMyOwnerRole } from "@/features/owner-accounts/owner-access";
import type {
  AdminOwnerPayouts,
  TripBoatRef,
} from "@/features/owner-accounts/owner-accounts.types";
import {
  approvePayoutSchema,
  ownerPayoutSchema,
  payoutMethodSchema,
  releasePaySchema,
  voidPayoutSchema,
  zelleContactSchema,
} from "@/features/owner-accounts/owner-accounts.validation";
import type { MyPayoutsVM, OwnerPayoutRow } from "@/features/owner-dashboard/owner.types";
import { staffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { sumCents } from "@/shared/money";
import type { OwnerPayoutSetup, PayoutRecord } from "./payout.types";
import {
  getPayoutAccount,
  getPayoutSetup,
  payoutLines,
  tripBoatLabels,
} from "./queries/payouts.reads";
import * as payoutUseCases from "./use-cases";

/**
 * Owner payouts (W3-4). In the owner portal, the Owner role sets up how
 * they're paid (direct deposit through Stripe, or Zelle) and sees what went
 * out; managers see no money (rule 11.5). A super admin releases each trip
 * boat's direct deposit (the daily run sends only released pay), approves a
 * new or changed Zelle or bank before anything goes to it, records Zelle and
 * paid-outside-the-app payouts per trip boat, and takes one back by voiding
 * it: a new correcting row, never a delete.
 */

const accountIdSchema = z.string().uuid("Owner not found");

/** What each trip boat in these lines and rows is, for showing them. */
async function tripBoatRefs(tripBoatIds: string[]): Promise<Record<string, TripBoatRef>> {
  const labels = await tripBoatLabels(db, [...new Set(tripBoatIds)]);
  const refs: Record<string, TripBoatRef> = {};
  for (const [id, l] of labels) {
    refs[id] = {
      tripId: l.tripId,
      tripRef: l.tripRef,
      boatName: l.boatName,
      startsAt: l.startsAt,
      timezone: l.timezone,
    };
  }
  return refs;
}

// ── Owner portal: how they're paid ──────────────────────────────────────────

export async function getMyPayoutSetup(): Promise<OwnerPayoutSetup> {
  const { current } = await assertMyOwnerRole();
  return getPayoutSetup(db, current.accountId);
}

/** Starts (or continues) direct deposit setup; returns the Stripe page to send them to. */
export async function startMyDirectDeposit(): Promise<string> {
  const { current, user } = await assertMyOwnerRole();
  return payoutUseCases.startDirectDepositFlow(current.accountId, user.email);
}

/** Back from Stripe: reads where their setup stands. */
export async function syncMyDirectDeposit(): Promise<OwnerPayoutSetup> {
  const { current } = await assertMyOwnerRole();
  return payoutUseCases.syncStripeAccountFlow(current.accountId);
}

export async function openMyStripeDashboard(): Promise<string> {
  const { current } = await assertMyOwnerRole();
  return payoutUseCases.openStripeDashboardFlow(current.accountId);
}

export async function saveMyZelle(input: unknown): Promise<void> {
  const { current, actor } = await assertMyOwnerRole();
  const { zelleContact } = parseOrThrow(z.object({ zelleContact: zelleContactSchema }), input);
  await runUseCase(
    payoutUseCases.saveZelle,
    { ownerAccountId: current.accountId, zelleContact: zelleContact ?? null },
    actor
  );
}

export async function chooseMyPayoutMethod(method: unknown): Promise<void> {
  const { current, actor } = await assertMyOwnerRole();
  await runUseCase(
    payoutUseCases.choosePayoutMethod,
    { ownerAccountId: current.accountId, method: parseOrThrow(payoutMethodSchema, method) },
    actor
  );
}

/** The rows an owner sees: money that reached them, is on its way, or came back (PORTALS 8.7). */
const OWNER_VISIBLE: ReadonlySet<PayoutRecord["status"]> = new Set([
  "PAID",
  "HELD",
  "PENDING",
  "FAILED",
  "REVERSED",
]);

/**
 * The Owner role's payouts: what's owed now (trips over, nothing holding
 * them), what's waiting in their Stripe balance, and every payout with the
 * trip it was for.
 */
export async function getMyPayouts(): Promise<MyPayoutsVM> {
  const { current } = await assertMyOwnerRole();
  const payouts = await payoutUseCases.listOwnerPayouts(db, current.accountId, new Date());
  const shown = payouts.history.filter((p) => OWNER_VISIBLE.has(p.status));
  const refs = await tripBoatRefs(shown.map((p) => p.tripBoatId));
  const history: OwnerPayoutRow[] = [];
  for (const p of shown) {
    const ref = refs[p.tripBoatId];
    if (!ref) continue;
    history.push({
      id: p.id,
      tripBoatId: p.tripBoatId,
      // All of a returned row went back to KOS: show what went back, not $0.
      amountCents: p.status === "REVERSED" ? p.amountCents : p.amountCents - p.reversedCents,
      method: p.method,
      status: p.status,
      isCorrection: p.voidsPayoutId !== null,
      at: p.paidAt ?? p.createdAt,
      tripRef: ref.tripRef,
      boatName: ref.boatName,
      tripStartsAt: ref.startsAt,
      timezone: ref.timezone,
    });
  }
  return { owedNowCents: payouts.owedNowCents, heldCents: payouts.heldCents, history };
}

// ── Admin: paying owners ────────────────────────────────────────────────────

/** One owner's payout lines still in play and their payout history, for the admin owner page. */
export async function getOwnerPayouts(accountId: string): Promise<AdminOwnerPayouts> {
  const me = await assertCan({ payout: ["view"] });
  const id = parseOrThrow(accountIdSchema, accountId);
  const now = new Date();
  const payouts = await payoutUseCases.listOwnerPayouts(db, id, now);
  const tripBoats = await tripBoatRefs([
    ...payouts.lines.map((l) => l.tripBoatId),
    ...payouts.history.map((p) => p.tripBoatId),
  ]);
  const upcoming = payouts.lines.filter((l) => l.endsAt.getTime() > now.getTime() && !l.hold);
  return {
    ...payouts,
    tripBoats,
    upcomingUnpaidCents: sumCents(upcoming.map((l) => Math.max(0, l.position.unpaidCents))),
    upcomingHeldCents: sumCents(upcoming.map((l) => l.position.heldCents)),
    canManage: can(me, { payout: ["manage"] }),
  };
}

/**
 * Staff record owner pay sent outside Stripe for one of this owner's trip
 * boats: a Zelle they made, or one made before the app tracked payouts.
 */
export async function recordOwnerZellePayout(accountId: string, input: unknown): Promise<void> {
  const me = await assertCan({ payout: ["manage"] });
  const id = parseOrThrow(accountIdSchema, accountId);
  const { tripBoatId, amountDollars, method, paidOn, reference, notifyOwner } = parseOrThrow(
    ownerPayoutSchema,
    input
  );
  // The page names the owner: the trip boat has to be theirs now.
  const [line] = await payoutLines(db, { tripBoatIds: [tripBoatId] }, new Date());
  if (!line || line.ownerAccountId !== id) {
    throw new AccessDenied("That trip isn't this owner's.", 404);
  }
  await runUseCase(
    payoutUseCases.recordOwnerPayout,
    {
      tripBoatId,
      amountCents: Math.round(amountDollars * 100),
      method,
      paidOn,
      reference: reference ?? null,
      notifyOwner,
    },
    staffActor(me)
  );
}

/** Releases one trip boat's direct deposit: the next daily run sends it (B37). */
export async function releaseOwnerPay(raw: unknown): Promise<void> {
  const me = await assertCan({ payout: ["manage"] });
  const { tripBoatId } = parseOrThrow(releasePaySchema, raw);
  await runUseCase(payoutUseCases.releaseOwnerPay, { tripBoatId }, staffActor(me));
}

/** Approves an owner's Zelle and bank as the super admin saw them (B39). */
export async function approveOwnerPayoutDetails(accountId: string, raw: unknown): Promise<void> {
  const me = await assertCan({ payout: ["manage"] });
  const id = parseOrThrow(accountIdSchema, accountId);
  const { seen } = parseOrThrow(approvePayoutSchema, raw);
  await runUseCase(
    payoutUseCases.approvePayoutAccount,
    { ownerAccountId: id, seen },
    staffActor(me)
  );
}

/** Voids a recorded payout with a new correcting row (replaces removing it). */
export async function voidOwnerPayout(raw: unknown): Promise<void> {
  const me = await assertCan({ payout: ["manage"] });
  const input = parseOrThrow(voidPayoutSchema, raw);
  await runUseCase(payoutUseCases.voidOwnerPayout, input, staffActor(me));
}

/** Re-reads an owner's Stripe setup (e.g. after they finish it). */
export async function refreshOwnerDirectDeposit(accountId: string): Promise<OwnerPayoutSetup> {
  await assertCan({ owner: ["edit"] });
  const id = parseOrThrow(accountIdSchema, accountId);
  if (!(await getPayoutAccount(db, id))) throw new AccessDenied("Owner not found", 404);
  return payoutUseCases.syncStripeAccountFlow(id);
}
