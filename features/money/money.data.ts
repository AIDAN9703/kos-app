import "server-only";

import { db } from "@/database/client";
import { unsettledLines } from "@/features/owner-payouts/queries/payouts.reads";
import { outstandingBalances } from "@/features/reports/queries/dashboard.reads";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { groupToCollect, groupToPay } from "./domain/money-groups";
import type { ToCollect, ToPay } from "./money.types";
import { failedPayoutFacts, ownerPayFacts } from "./queries/money.reads";

/**
 * Money (PORTALS 9.9, wave 1): every dollar someone has to act on. To
 * collect reads the guest balances the desk already reads; To pay reads the
 * owner payout lines the owner pages already read. Both are admins': every
 * guest's balance (trip:view-all) and owner pay (payout:view).
 */

/** Guest balances on booked trips, in Overdue, Due this week and Later. */
export async function getMoneyToCollect(): Promise<ToCollect> {
  await assertCan({ trip: ["view-all"] });
  const now = new Date();
  const balances = await outstandingBalances(db, now);
  return groupToCollect(balances, now);
}

/** Owner pay: Zelle to send, direct deposit going out on its own, decisions and failed payouts. */
export async function getMoneyToPay(): Promise<ToPay> {
  await assertCan({ payout: ["view"] });
  const now = new Date();
  const [lines, failed] = await Promise.all([
    unsettledLines(db, {}, now),
    failedPayoutFacts(db, now),
  ]);
  const owners = await ownerPayFacts(db, [
    ...lines.map((l) => l.ownerAccountId),
    ...failed.map((f) => f.ownerAccountId),
  ]);
  return groupToPay({ lines, owners, failed, now });
}
