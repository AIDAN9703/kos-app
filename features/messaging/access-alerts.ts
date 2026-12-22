import { randomUUID } from "node:crypto";
import { db } from "@/database/client";
import { ADMIN_MEMBERS_HREF } from "@/shared/lib/constants/navigation-data";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import {
  ACCESS_ALERT_KEY,
  accessAlert,
  needsAccessAlert,
  oldAddressAlert,
  type AccessChange,
} from "./access-change";
import { superAdminEmails } from "./queries/messages.reads";
import { accessAlertRecipients } from "./recipients";
import { sendMessage, type SendResult } from "./send";

export type { AccessChange, AccessChangeKind } from "./access-change";

/**
 * After a staff or broker login's access changed (the doors in
 * features/users/user.data.ts and Add person > Broker): one email to every
 * super admin who can sign in, the one who made it too, saying who did it,
 * to whom, what changed and when, with a link to Settings > Workspace
 * members (accessAlert). On an email change, the login's old address gets
 * its own copy (oldAddressAlert). Recipients are read from the logins
 * (accessAlertRecipients), never ADMIN_ALERT_EMAIL. Sent through
 * sendMessage as team mail, so off production it goes to the test inbox
 * like every team alert. A change that isn't a staff or broker login's, or
 * that changed nothing (needsAccessAlert), sends nothing.
 *
 * Called once the change is saved. Never throws: an alert must never undo
 * or fail the access change. Each message row is keyed
 * `team:access_changed:<login id>:<uuid>:to:<address>`, so every change is
 * its own email. Returns what sendMessage did for each recipient; a
 * "failed" closes the list when something threw on the way.
 */
export async function alertAccessChange(change: AccessChange): Promise<SendResult[]> {
  const results: SendResult[] = [];
  try {
    if (!needsAccessAlert(change)) return results;
    const { superAdmins, oldAddress } = accessAlertRecipients(change, await superAdminEmails(db));
    const key = `${ACCESS_ALERT_KEY}:${change.person.id}:${randomUUID()}`;
    const data = accessAlert(change, `${getBaseUrl()}${ADMIN_MEMBERS_HREF}`);
    for (const address of superAdmins) {
      results.push(
        await sendMessage({
          dedupeKey: `${key}:to:${address}`,
          channel: "EMAIL",
          template: "team.alert",
          data,
          to: { address },
          audience: "team",
          links: {},
        })
      );
    }
    if (oldAddress) {
      results.push(
        await sendMessage({
          dedupeKey: `${key}:to:${oldAddress}`,
          channel: "EMAIL",
          template: "team.alert",
          data: oldAddressAlert(change),
          to: { address: oldAddress, name: change.person.name || null },
          audience: "team",
          links: {},
        })
      );
    }
    if (results.length === 0) {
      console.warn(`[alert] No super admin to tell: ${data.subject}`);
    }
    return results;
  } catch (error) {
    console.error(`[alert] Couldn't tell the super admins about an access change`, error);
    return [...results, "failed"];
  }
}
