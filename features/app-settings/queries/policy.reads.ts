import { eq } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { appSettings } from "@/database/schema";
import { DEFAULT_POLICY, type Policy } from "@/shared/domain/policy";

/** The policy numbers of the app_setting row. */
export function policyFromRow(row: typeof appSettings.$inferSelect): Policy {
  return {
    serviceFeeBps: row.serviceFeeBps,
    depositBps: row.depositBps,
    balanceDueDays: row.balanceDueDays,
    quoteHoldHours: row.quoteHoldHours,
    balanceReminderDays: row.balanceReminderDays,
    notConfirmedAlertHours: row.notConfirmedAlertHours,
    ownerAnswerHours: row.ownerAnswerHours,
    brokerMaxDiscountBps: row.brokerMaxDiscountBps,
    priceRoundingCents: row.priceRoundingCents,
    mailingAddress: row.mailingAddress,
    updatedAt: row.updatedAt,
  };
}

/**
 * The policy numbers from app_setting (DEFAULT_POLICY when the row isn't there; 0086 makes
 * sure it is). The door wraps it in React cache().
 */
export async function getPolicy(q: Queryable): Promise<Policy> {
  const [row] = await q.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
  return row ? policyFromRow(row) : { ...DEFAULT_POLICY };
}
