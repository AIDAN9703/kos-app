import { createHash } from "node:crypto";
import { db } from "@/database/client";
import { sendMessage } from "@/features/messaging/send";
import { localDate } from "@/shared/domain/local-time";
import { sumCents } from "@/shared/money";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { getPayoutAccount, ownerPayRecipients, tripBoatLabels } from "../queries/payouts.reads";

/**
 * Emails the account's Owners (Managers see no money) that money went out:
 * owner.paid, one message per recipient, keyed
 * owner_paid:<ownerAccountId>:<sha1 of payout ids>:to:<address>, so a repeat
 * sends nothing. For ctx.after; never throws, since the payout already
 * happened.
 */
export async function notifyOwnerPaidFlow(i: {
  ownerAccountId: string;
  method: "STRIPE" | "ZELLE" | "OUTSIDE_APP";
  payoutIds: string[];
  lines: { tripBoatId: string; cents: number }[];
}): Promise<void> {
  try {
    if (i.lines.length === 0) return;
    const account = await getPayoutAccount(db, i.ownerAccountId);
    if (!account || account.isHouse) return;
    const labels = await tripBoatLabels(
      db,
      i.lines.map((l) => l.tripBoatId)
    );
    const payouts = i.lines.flatMap((l) => {
      const label = labels.get(l.tripBoatId);
      return label
        ? [
            {
              tripRef: label.tripRef,
              boatName: label.boatName,
              tripDate: localDate(label.startsAt, label.timezone),
              amountCents: l.cents,
            },
          ]
        : [];
    });
    if (payouts.length === 0) return;
    const ids = [...i.payoutIds].sort().join(",");
    const key = `owner_paid:${i.ownerAccountId}:${createHash("sha1").update(ids).digest("hex")}`;
    for (const to of await ownerPayRecipients(db, i.ownerAccountId)) {
      await sendMessage({
        dedupeKey: `${key}:to:${to.email.toLowerCase()}`,
        channel: "EMAIL",
        template: "owner.paid",
        data: {
          ownerName: to.name ?? account.name,
          method: i.method,
          totalCents: sumCents(payouts.map((p) => p.amountCents)),
          payouts,
          earningsUrl: `${getBaseUrl()}/owner/earnings`,
        },
        to: { address: to.email, name: to.name },
        audience: "owner",
        links: { ownerAccountId: i.ownerAccountId },
      });
    }
  } catch (error) {
    console.error("[Payouts] Owner payout email failed:", error);
  }
}
