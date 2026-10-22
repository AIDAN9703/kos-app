import type { Actor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import type { TripBoatLabel } from "../queries/payouts.reads";
import { createTransfer, reverseTransfer } from "../stripe-connect";
import type { TransferClaim } from "./claim-made-up-transfer";
import { nextReversal, type ReversalTarget } from "./next-reversal";
import { transferDescription } from "./payout-rules";
import { recordReversal } from "./record-reversal";
import { recordTransferResult } from "./record-transfer-result";
import { syncStripeAccountFlow } from "./sync-stripe-account.flow";

/**
 * The two ways the engine moves an owner's money in Stripe, each the same
 * pattern: our row first (claimed PENDING, or HELD), then Stripe with an
 * idempotency key made from that row, then the result in its own transaction.
 * A crash between the two, or no clear answer from Stripe, leaves a PENDING
 * row the daily run settles from what Stripe actually did.
 */

/**
 * Sends a claimed transfer and records what Stripe did. When Stripe says the
 * owner's account can't take money, their setup is re-read so the app stops
 * trying. Never throws for a Stripe refusal: it returns the reason. With no
 * clear answer (`unknown`) nothing is recorded: the row stays PENDING, so it
 * still counts as on its way and nothing else is sent for it until the daily
 * run has looked.
 */
export async function sendClaimedTransfer(
  claim: TransferClaim,
  label: TripBoatLabel | undefined,
  actor: Actor
): Promise<{ ok: true } | { ok: false; failure: string; unknown?: true }> {
  const sent = await createTransfer({
    payoutId: claim.payoutId,
    amountCents: claim.amountCents,
    destination: claim.destination,
    sourceChargeId: claim.sourceChargeId ?? undefined,
    tripBoatId: claim.tripBoatId,
    description: label ? transferDescription(label) : `KOS Yachts trip boat ${claim.tripBoatId}`,
  });
  if (sent.unknown) {
    return {
      ok: false,
      failure:
        "Stripe didn't confirm the transfer, so it may or may not have gone. The next daily run checks what Stripe did.",
      unknown: true,
    };
  }
  const failure = sent.failure ?? "Stripe didn't say why.";
  await runUseCase(
    recordTransferResult,
    {
      payoutId: claim.payoutId,
      result: sent.transferId ? { transferId: sent.transferId } : { failure },
    },
    actor
  );
  if (sent.transferId) return { ok: true };
  if (sent.code === "insufficient_capabilities_for_transfer") {
    await syncStripeAccountFlow(claim.ownerAccountId).catch(() => undefined);
  }
  return { ok: false, failure };
}

/** A pass never asks Stripe more often than this (each step records progress or skips a row). */
const MAX_REVERSAL_STEPS = 25;

/**
 * Pulls back from an owner's Stripe account the money held on a trip boat
 * that isn't owed any more (`target`), newest share first. Each step is
 * worked out from a fresh read under the trip boat's lock (nextReversal), so
 * two passes at once can't both pull back the same excess. Returns what came
 * back, what Stripe wouldn't pull back yet (`stuckCents`: the guest's card
 * payment may still be settling, or another pass held the key; the daily run
 * tries again), and what came back on a row that was released meanwhile
 * (`unrecordedCents`: logged, and the team settles it with the owner).
 */
export async function reverseHeld(
  tripBoatId: string,
  target: ReversalTarget,
  why: string,
  actor: Actor
): Promise<{ reversedCents: number; stuckCents: number; unrecordedCents: number }> {
  let reversed = 0;
  let unrecorded = 0;
  const skip: string[] = [];
  for (let i = 0; i < MAX_REVERSAL_STEPS; i++) {
    const { leftCents, step } = await runUseCase(nextReversal, { tripBoatId, target, skip }, actor);
    if (!step) {
      return { reversedCents: reversed, stuckCents: leftCents, unrecordedCents: unrecorded };
    }
    const total = await reverseTransfer({ ...step, why });
    if (total === null) {
      skip.push(step.payoutId);
      continue;
    }
    const { addedCents, recorded } = await runUseCase(
      recordReversal,
      { payoutId: step.payoutId, reversedTotalCents: total, why },
      actor
    );
    if (recorded) reversed += addedCents;
    else unrecorded += addedCents;
    // A row that gained nothing, or isn't HELD any more, isn't asked again in this pass.
    if (!recorded || addedCents <= 0) skip.push(step.payoutId);
  }
  const { leftCents } = await runUseCase(nextReversal, { tripBoatId, target, skip }, actor);
  return { reversedCents: reversed, stuckCents: leftCents, unrecordedCents: unrecorded };
}
