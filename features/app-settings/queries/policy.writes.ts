import { eq, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { appSettings } from "@/database/schema";
import type { Policy } from "@/shared/domain/policy";
import { policyFromRow } from "./policy.reads";

type PolicyPatch = Partial<Omit<Policy, "updatedAt">>;

const PATCHABLE = [
  "serviceFeeBps",
  "depositBps",
  "balanceDueDays",
  "quoteHoldHours",
  "balanceReminderDays",
  "notConfirmedAlertHours",
  "ownerAnswerHours",
  "brokerMaxDiscountBps",
  "priceRoundingCents",
  "mailingAddress",
] as const satisfies readonly (keyof PolicyPatch)[];

/**
 * Locks the settings row, writes the fields that change, and returns the
 * policy before and after. A patch that changes nothing writes nothing (after
 * = before). The table's CHECKs guard the ranges; updatePolicy checks them
 * first, with messages a person can read.
 */
export async function updatePolicyRow(
  tx: Tx,
  patch: PolicyPatch,
  userId: string
): Promise<{ before: Policy; after: Policy }> {
  const [row] = await tx.select().from(appSettings).where(eq(appSettings.id, 1)).for("update");
  if (!row) throw new Error("The app_setting row is missing (migration 0086 inserts it)");
  const before = policyFromRow(row);

  const changes: PolicyPatch = {};
  for (const key of PATCHABLE) {
    const value = patch[key];
    if (value !== undefined && value !== before[key]) Object.assign(changes, { [key]: value });
  }
  if (Object.keys(changes).length === 0) return { before, after: before };

  const [updated] = await tx
    .update(appSettings)
    .set({ ...changes, updatedBy: userId, updatedAt: sql`now()` })
    .where(eq(appSettings.id, 1))
    .returning();
  return { before, after: policyFromRow(updated) };
}
