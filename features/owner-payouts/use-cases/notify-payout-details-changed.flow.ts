import { db } from "@/database/client";
import { alertTeam } from "@/features/messaging/alerts";
import { sendMessage } from "@/features/messaging/send";
import { getUserName } from "@/features/trips/queries/trips.reads";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { changedAtWords, changeWords, type PayoutDetailChange } from "../domain/payout-details";
import { getPayoutAccount, ownerPayRecipients } from "../queries/payouts.reads";

/**
 * After an Owner changed the account's Zelle contact or payout method from
 * the portal (recordPayoutDetailsChange): a team alert to ADMIN_ALERT_EMAIL
 * and an email to every Owner of the account (owner.payout_details_changed;
 * Managers see no money), each saying what changed, when and by whom, once
 * per change (keyed by its event). So a change nobody made is caught before
 * a super admin approves it (payout-approval.ts). For ctx.after; never
 * throws, since the change is already saved.
 */
export async function notifyPayoutDetailsChangedFlow(i: {
  ownerAccountId: string;
  eventId: string;
  changes: PayoutDetailChange[];
  userId: string;
  at: Date;
}): Promise<void> {
  try {
    const account = await getPayoutAccount(db, i.ownerAccountId);
    const by = await getUserName(db, i.userId);
    const owner = account?.name ?? "An owner";
    await alertTeam({
      kind: "payout_details_changed",
      subject: `${owner} changed their payout details`,
      heading: `${owner} changed their payout details`,
      lines: [
        { label: "Owner", value: owner },
        ...i.changes.map((c) => ({ label: c.label, value: changeWords(c) })),
        { label: "When", value: changedAtWords(i.at) },
        { label: "By", value: by },
      ],
      note: "Saved in the owner portal. Nothing is paid to it until a super admin approves it on the owner's page: call the owner on a number you already have first.",
      link: `/admin/directory/owners/${i.ownerAccountId}`,
      dedupeKey: `team:payout_details_changed:${i.eventId}`,
    });
    for (const to of await ownerPayRecipients(db, i.ownerAccountId)) {
      await sendMessage({
        dedupeKey: `owner_payout_details:${i.eventId}:to:${to.email.toLowerCase()}`,
        channel: "EMAIL",
        template: "owner.payout_details_changed",
        data: {
          ownerName: to.name,
          accountName: owner,
          changes: i.changes,
          when: changedAtWords(i.at),
          changedBy: by,
          earningsUrl: `${getBaseUrl()}/owner/earnings`,
        },
        to: { address: to.email, name: to.name },
        audience: "owner",
        links: { ownerAccountId: i.ownerAccountId },
      });
    }
  } catch (error) {
    console.error("[Payouts] Payout details alert failed:", error);
  }
}
