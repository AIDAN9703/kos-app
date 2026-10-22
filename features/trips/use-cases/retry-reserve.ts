import type { Ctx } from "@/shared/lib/use-case";
import type { ReserveOutcome } from "../trip.types";
import { reserveIfPaid } from "./reserve-if-paid";
import { moneyNow } from "./trip-helpers";

/**
 * After an edit that can make a paid trip reservable (a lower price or
 * deposit, new dates for one whose dates were taken, a reopened trip): a
 * Requested or Quoted trip with money paid, or on pay later, tries
 * reserveIfPaid again. The event says why it reserved: paid enough, or pay
 * later when what's paid isn't enough. Not in the barrel.
 */
export async function retryReserve(ctx: Ctx, tripId: string): Promise<ReserveOutcome | null> {
  const { facts, money } = await moneyNow(ctx, tripId);
  if (facts.stage !== "REQUESTED" && facts.stage !== "QUOTED") return null;
  if (money.paidCents <= 0 && !facts.schedule.payLater) return null;
  const paidEnough =
    money.requiredToReserveCents > 0 && money.paidCents >= money.requiredToReserveCents;
  return reserveIfPaid(ctx, {
    tripId,
    via: paidEnough || !facts.schedule.payLater ? "payment" : "pay_later",
  });
}
