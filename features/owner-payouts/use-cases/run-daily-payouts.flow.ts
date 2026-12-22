import { createHash } from "node:crypto";
import { db } from "@/database/client";
import { alertTeam } from "@/features/messaging/alerts";
import { cronActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { payoutDue } from "../domain/payout-date";
import type { PayoutLine, PayoutRun } from "../payout.types";
import {
  getPayoutAccount,
  heldForPausedOwners,
  heldForPreviousOwners,
  heldRowsForRelease,
  linesHoldingTooMuch,
  stripeReadyOwners,
  stuckPendingTransfers,
  tripBoatLabels,
  unsettledLines,
  type PayoutAccount,
} from "../queries/payouts.reads";
import { findTransferForPayout, kosAvailableCents, releaseToBank } from "../stripe-connect";
import { claimMadeUpTransfer } from "./claim-made-up-transfer";
import { reverseHeld, sendClaimedTransfer } from "./money-moves.flow";
import { awaitsDecision, holdReason, tripDay } from "./payout-rules";
import { recordBankRelease } from "./record-bank-release";
import { recordTransferResult } from "./record-transfer-result";

const ACTOR = cronActor("owner-payouts");

/** A transfer still PENDING after this long was cut off, or Stripe gave no clear answer. */
const STUCK_TRANSFER_MS = 30 * 60 * 1000;
const HOUR_MS = 3_600_000;
/**
 * Card and bank payments settle in the owner's Stripe balance within days.
 * When their balance still can't cover a release this long after the trip
 * ended, it's something else (money pulled back after a deposit, a dispute
 * debit, a different Stripe account) and the team is told.
 */
const SETTLING_DAYS = 7;

interface Problem {
  owner: string;
  line: { boatName: string; startsAt: Date; timezone: string } | null;
  why: string;
}

/**
 * The daily owner-payouts job, for trip boats due by the payout date rule
 * (payoutDue: the local day after the trip has begun in its zone, 8.6), for
 * owners Stripe can pay. Only pay a super admin released is sent (B37), and
 * only to a bank a super admin approved (B39); pay released before the bank
 * changed waits, and the team hears why. A line the run doesn't pay (Zelle)
 * still has what's held in their Stripe balance released to their bank.
 * 1. settles transfers cut off mid-way, and pulls back money held that isn't
 *    owed any more (a previous owner's, or above a lowered owner pay);
 * 2. makes up what guest payments didn't cover, from KOS's available balance,
 *    for trips that ended after the owner set up direct deposit;
 * 3. releases what's held in each owner's Stripe balance to their bank, one
 *    deposit per owner per run, and emails them.
 * Pay that a hold stops (payoutHold) waits, and the team hears why. Safe to
 * run twice at once: a transfer is only claimed while there's still a gap,
 * and the same rows give the same deposit. Everything is tried again
 * tomorrow.
 */
export async function runDailyPayoutsFlow(now: Date = new Date()): Promise<PayoutRun> {
  const run: PayoutRun = {
    released: 0,
    releasedCents: 0,
    madeUpCents: 0,
    reversedCents: 0,
    waiting: 0,
    failed: 0,
  };
  const problems: Problem[] = [];

  await settleStuckTransfersFlow(now);
  run.reversedCents += await retryReversals(now, problems);

  const owners = await stripeReadyOwners(db);
  const byId = new Map(owners.map((a) => [a.id, a]));

  // Trips that are over, then only those whose payout day has begun where they were.
  const paused = await heldForPausedOwners(db, now, [...byId.keys()]);
  const pausedLabels = await tripBoatLabels(
    db,
    paused.map((p) => p.tripBoatId)
  );
  for (const p of paused) {
    const label = pausedLabels.get(p.tripBoatId) ?? null;
    if (label && !payoutDue(label.endsAt, label.timezone, now)) continue;
    problems.push({
      owner: p.ownerName,
      line: label,
      why: "Their pay is held in their Stripe account, but Stripe can't pay it out to them (their payouts are paused or direct deposit was disconnected). Ask them to open their Stripe dashboard (Earnings → Stripe dashboard); it goes to their bank on the next run after that.",
    });
  }

  const lines = (
    await unsettledLines(db, { ownerAccountIds: [...byId.keys()], endedBy: now }, now)
  ).filter(
    (l) =>
      payoutDue(l.endsAt, l.timezone, now) &&
      l.position.pendingCents === 0 &&
      // Still owed, or more is held for the owner than they're owed now.
      (l.position.unpaidCents > 0 || (l.position.heldCents > 0 && l.position.uncoveredCents < 0))
  );

  let available: number | null = null;
  /** Per owner: the trip boats to release, with when each trip ended. */
  const releasing = new Map<string, Map<string, Date>>();
  for (const line of lines) {
    const owner = byId.get(line.ownerAccountId);
    if (!owner) continue;
    if (line.hold) {
      run.waiting += 1;
      if (line.hold !== "NOT_BOOKED" || line.position.heldCents > 0) {
        // No amounts in a team alert: the trip page shows the suggested pay.
        const why = holdReason({ ...line, suggestedAfterCancelCents: null });
        problems.push({ owner: owner.name, line, why });
      }
      continue;
    }
    // Zelle with nothing held in their Stripe: sent by hand (Money's Send by Zelle).
    if (!line.autoPaid && line.position.heldCents <= 0) continue;
    // Waiting for a super admin's Release: Needs you and Money list it.
    if (!line.releasedAt) {
      run.waiting += 1;
      continue;
    }
    if (!line.bankApproved) {
      run.waiting += 1;
      problems.push({
        owner: owner.name,
        line,
        why: "Released, but their bank is new or changed since a super admin approved it, so nothing was sent. Approve it on their page if it's really theirs; it goes on the next run.",
      });
      continue;
    }
    const gap = line.position.uncoveredCents;
    if (gap > 0 && line.autoPaid) {
      if (available === null) {
        available = await kosAvailableCents().catch((error: unknown) => {
          problems.push({
            owner: "KOS Yachts",
            line: null,
            why: `Couldn't read KOS's Stripe balance: ${messageOf(error)}`,
          });
          return 0;
        });
      }
      if (gap > available) {
        run.waiting += 1;
        problems.push({
          owner: owner.name,
          line,
          why: "Part of their pay is waiting for KOS's Stripe balance to cover it",
        });
      } else {
        const made = await makeUp(line, owner, gap);
        if (made.ok) {
          available -= gap;
          run.madeUpCents += gap;
        } else if (made.unknown) {
          // It may have gone: count it against the balance, and look again tomorrow.
          available -= gap;
          run.waiting += 1;
          problems.push({ owner: owner.name, line, why: made.failure ?? "" });
        } else if (made.failure) {
          run.failed += 1;
          problems.push({ owner: owner.name, line, why: made.failure });
        }
      }
    } else if (gap < 0 && line.position.heldCents > 0) {
      // Only held money can come back; anything already paid stays paid.
      const excess = Math.min(-gap, line.position.heldCents);
      const moved = await reverseHeld(
        line.tripBoatId,
        { kind: "above-pay", ownerAccountId: owner.id },
        "Owner pay lowered",
        ACTOR
      ).catch((error: unknown) => {
        console.error(`[Payouts] Couldn't pull back on ${line.tripBoatId}:`, error);
        return { reversedCents: 0, stuckCents: excess, unrecordedCents: 0 };
      });
      run.reversedCents += moved.reversedCents;
      if (moved.unrecordedCents > 0) problems.push(unrecordedProblem(owner.name, line));
      if (moved.stuckCents > 0) {
        // Releasing now would send the excess to their bank too.
        problems.push({
          owner: owner.name,
          line,
          why: "Their pay went down, but Stripe wouldn't pull back the extra yet, so nothing was released for this boat.",
        });
        continue;
      }
    }
    const ends = releasing.get(owner.id) ?? new Map<string, Date>();
    ends.set(line.tripBoatId, line.endsAt);
    releasing.set(owner.id, ends);
  }

  for (const [ownerAccountId, ends] of releasing) {
    const owner = byId.get(ownerAccountId)!;
    const released = await release(owner, ends, now);
    if (released.kind === "released") {
      run.released += released.lines.length;
      run.releasedCents += released.lines.reduce((n, l) => n + l.cents, 0);
    } else if (released.kind === "failed") {
      run.failed += 1;
      problems.push({ owner: owner.name, line: null, why: released.why });
    }
  }

  if (problems.length > 0) {
    await alertTeam({
      kind: "owner_payouts",
      subject: `${problems.length} owner ${problems.length === 1 ? "payout needs" : "payouts need"} a look`,
      heading: "Owner payouts need a look",
      lines: problems.map(({ owner, line, why }) => ({
        label: owner,
        value: line ? `${tripDay(line)}\n${why}` : why,
      })),
      // No amounts in a team alert (alert-figures.ts): the owner's page has them.
      note: "Everything is tried again on tomorrow's run. Details and figures are on the owner's page under Payouts.",
      link: "/admin/directory?role=owner",
      dedupeKey: `team:owner_payouts:run:${now.toISOString().slice(0, 10)}`,
    });
  }
  return run;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Money that came back from a row released meanwhile: the row can't show it, so the team settles it. */
function unrecordedProblem(owner: string, line: Problem["line"]): Problem {
  return {
    owner,
    line,
    why: "Money was pulled back from their Stripe balance after it was released to their bank (their balance may be negative). Settle it with the owner.",
  };
}

/**
 * Makes up a line's gap from KOS's balance. `failure` is null when there was
 * nothing to claim any more; `unknown` when Stripe gave no clear answer (the
 * row stays PENDING until the next run looks).
 */
async function makeUp(
  line: PayoutLine,
  owner: PayoutAccount,
  gap: number
): Promise<{ ok: true } | { ok: false; failure: string | null; unknown?: true }> {
  try {
    const claim = await runUseCase(
      claimMadeUpTransfer,
      { tripBoatId: line.tripBoatId, ownerAccountId: owner.id, amountCents: gap },
      ACTOR
    );
    if (!claim) return { ok: false, failure: null };
    const sent = await sendClaimedTransfer(claim, line, ACTOR);
    if (sent.ok) return { ok: true };
    if (sent.unknown) return { ok: false, failure: sent.failure, unknown: true };
    return { ok: false, failure: `Stripe didn't send it. ${sent.failure}` };
  } catch (error) {
    return { ok: false, failure: messageOf(error) };
  }
}

/**
 * Releases what's held for these trip boats (with when each trip ended) to
 * the owner's bank in one deposit. The same rows as they stand give the same
 * release key, so two runs at once make one deposit; a row that changed
 * since (pulled back, or put back after a failed deposit) gives a new one.
 */
async function release(
  owner: PayoutAccount,
  ends: Map<string, Date>,
  now: Date
): Promise<
  | { kind: "released"; lines: { tripBoatId: string; cents: number }[] }
  | { kind: "nothing" }
  | { kind: "failed"; why: string }
> {
  const held = await heldRowsForRelease(db, owner.id, [...ends.keys()]);
  const total = held.reduce((n, r) => n + r.netCents, 0);
  if (total <= 0 || !owner.stripeAccountId) return { kind: "nothing" };
  const releaseKey = createHash("sha256")
    .update(held.map((r) => `${r.id}:${r.netCents}:${r.updatedAt.getTime()}`).join(","))
    .digest("hex")
    .slice(0, 32);
  const heldTripBoats = [...new Set(held.map((r) => r.tripBoatId))];
  const deposit = await releaseToBank({
    stripeAccount: owner.stripeAccountId,
    amountCents: total,
    releaseKey,
    description: `KOS Yachts: ${heldTripBoats.length} ${heldTripBoats.length === 1 ? "charter" : "charters"}`,
  });
  if ("failure" in deposit) {
    if (deposit.code === "balance_insufficient") {
      // Within a week of the trip, the guest's payment may still be settling in
      // their Stripe balance: tomorrow, quietly. After that, the team hears.
      const firstEnded = Math.min(
        ...heldTripBoats.map((id) => ends.get(id)?.getTime() ?? now.getTime())
      );
      if (now.getTime() - firstEnded < SETTLING_DAYS * 24 * HOUR_MS) return { kind: "nothing" };
      return {
        kind: "failed",
        why: `Their pay is held for them, but their Stripe balance can't cover it, more than ${SETTLING_DAYS} days after the trip. Check their Stripe account: money pulled back after a deposit, a dispute, or a new Stripe account would explain it.`,
      };
    }
    return {
      kind: "failed",
      why: `Release to their bank failed: ${deposit.failure}`,
    };
  }
  try {
    const lines = await runUseCase(
      recordBankRelease,
      {
        ownerAccountId: owner.id,
        payoutIds: held.map((r) => r.id),
        tripBoatIds: heldTripBoats,
        stripePayoutId: deposit.payoutId,
        depositCents: total,
      },
      ACTOR,
      { now }
    );
    return { kind: "released", lines };
  } catch (error) {
    // The deposit went out; tomorrow's run finds it by its release key and records it then.
    return {
      kind: "failed",
      why: `A deposit went out but wasn't recorded yet: ${messageOf(error)}`,
    };
  }
}

/**
 * Transfers cut off before their row was saved (a crash, a dropped
 * connection, no clear answer from Stripe) stay PENDING and block the trip
 * boat: each one older than 30 minutes is settled from what Stripe actually
 * did, found by its row id among every transfer made since the row was
 * created. When Stripe doesn't answer, the row waits for the next run: it's
 * only called failed once Stripe has shown it never made it. The daily run
 * starts with it, and stripe-reconcile may call it too (4.10). Returns how
 * many it settled.
 */
async function settleStuckTransfersFlow(now: Date): Promise<number> {
  let settled = 0;
  for (const row of await stuckPendingTransfers(db, new Date(now.getTime() - STUCK_TRANSFER_MS))) {
    let transferId: string | null;
    try {
      transferId = await findTransferForPayout(row.id, row.createdAt);
    } catch {
      continue; // Stripe didn't answer: next run.
    }
    try {
      const { changed } = await runUseCase(
        recordTransferResult,
        {
          payoutId: row.id,
          result: transferId
            ? { transferId }
            : {
                failure:
                  "Stopped before Stripe confirmed; Stripe has no such transfer, so nothing was sent.",
              },
        },
        ACTOR,
        { now }
      );
      if (changed) settled += 1;
    } catch (error) {
      console.error(`[Payouts] Couldn't settle stuck transfer ${row.id}:`, error);
    }
  }
  return settled;
}

/**
 * Money held that isn't owed any more, where Stripe said "not yet" before:
 * previous owners' shares on trip boats that moved, and the excess above a
 * lowered owner pay (any trip date, but never while the pay waits for a
 * decision). Returns what came back; money pulled back from a row released
 * meanwhile goes to the team as a problem.
 */
async function retryReversals(now: Date, problems: Problem[]): Promise<number> {
  let reversed = 0;
  const note = async (tripBoatId: string, ownerAccountId: string | null, cents: number) => {
    if (cents <= 0) return;
    const owner = ownerAccountId ? await getPayoutAccount(db, ownerAccountId) : null;
    const label = (await tripBoatLabels(db, [tripBoatId])).get(tripBoatId) ?? null;
    problems.push(unrecordedProblem(owner?.name ?? "Previous owner", label));
  };
  for (const row of await heldForPreviousOwners(db, null)) {
    const moved = await reverseHeld(
      row.tripBoatId,
      { kind: "previous-owners" },
      "Trip moved to another owner",
      ACTOR
    ).catch(() => null);
    reversed += moved?.reversedCents ?? 0;
    await note(row.tripBoatId, null, moved?.unrecordedCents ?? 0);
  }
  for (const line of await linesHoldingTooMuch(db, now)) {
    if (awaitsDecision(line.hold)) continue;
    const moved = await reverseHeld(
      line.tripBoatId,
      { kind: "above-pay", ownerAccountId: line.ownerAccountId },
      "Owner pay lowered",
      ACTOR
    ).catch(() => null);
    reversed += moved?.reversedCents ?? 0;
    await note(line.tripBoatId, line.ownerAccountId, moved?.unrecordedCents ?? 0);
  }
  return reversed;
}
