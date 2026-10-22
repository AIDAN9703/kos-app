import type { Queryable } from "@/database/client";
import { sumCents } from "@/shared/money";
import type { OwnerPayouts } from "../payout.types";
import { listPayoutHistory, owedNowCents, payoutLines } from "../queries/payouts.reads";

/** How many payout rows the history shows. */
const HISTORY_LIMIT = 100;

/**
 * A reads helper: an owner's payout lines still in play (the trip isn't
 * over, or something is owed, held or on its way) and their payout history,
 * with what's owed now and what's held in their Stripe balance.
 */
export async function listOwnerPayouts(
  q: Queryable,
  ownerAccountId: string,
  now: Date
): Promise<OwnerPayouts> {
  const all = await payoutLines(q, { ownerAccountIds: [ownerAccountId] }, now);
  const lines = all.filter(
    (l) =>
      l.endsAt.getTime() > now.getTime() ||
      l.position.unpaidCents !== 0 ||
      l.position.heldCents > 0 ||
      l.position.pendingCents > 0
  );
  const history = await listPayoutHistory(q, ownerAccountId, HISTORY_LIMIT);
  return {
    lines,
    history,
    owedNowCents: sumCents(lines.map(owedNowCents)),
    heldCents: sumCents(lines.map((l) => l.position.heldCents)),
  };
}
