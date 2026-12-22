"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as brokerDoor from "./brokers.data";

/** Brokers: thin wrappers over brokers.data.ts, which checks access and validates. */

/** A person's page may sit at their customer id, so every Directory page is refreshed, and Money's Commissions. */
function refresh() {
  revalidatePath("/admin/directory", "layout");
  revalidatePath("/admin/money");
}

/**
 * Add person > Broker. On success, `userId` opens their page. Refused
 * because the email is already a login's: the email's field error, and
 * `userId` is that person, so the sheet can open their page.
 */
export async function addBrokerAction(raw: unknown): Promise<ActionResponse<{ userId: string }>> {
  try {
    const added = await brokerDoor.addBroker(raw);
    refresh();
    return {
      success: true,
      data: { userId: added.userId },
      message: added.accessIncomplete
        ? "Added, but their broker record and rate didn't save, and no email went. On their page, turn Broker off and on again in Access, set their rate in the Broker panel, then send the set-up email from ⋯."
        : added.reused
          ? "Added and emailed. Their earlier broker record is theirs now."
          : "Added. We emailed them how to sign in.",
    };
  } catch (error) {
    if (error instanceof brokerDoor.EmailHasLogin) {
      return { ...actionError(error, "Couldn't add them."), data: { userId: error.personId } };
    }
    return actionError(error, "Couldn't add them.");
  }
}

/**
 * Saves one edit to a broker: a row of their person page (rate, Zelle, or a
 * record with no login's details). `personId` is their person page (any of
 * their ids).
 */
export async function updateBrokerAction(
  personId: string,
  brokerId: string,
  patch: Record<string, unknown>
): Promise<ActionResponse<null>> {
  try {
    await brokerDoor.updateBrokerRecord(brokerId, patch);
    refresh();
    revalidatePath(`/admin/directory/${personId}`);
    return { success: true, data: null, message: "Saved." };
  } catch (error) {
    return actionError(error, "Couldn't save that change.");
  }
}

/** ⋯ Deactivate or Reactivate on a broker record with no login. */
export async function setBrokerRecordActiveAction(
  brokerId: string,
  active: boolean
): Promise<ActionResponse<null>> {
  try {
    await brokerDoor.setBrokerRecordActive(brokerId, active);
    refresh();
    return { success: true, data: null, message: active ? "Reactivated." : "Deactivated." };
  } catch (error) {
    return actionError(error, active ? "Couldn't reactivate them." : "Couldn't deactivate them.");
  }
}

/** ⋯ Delete broker on a broker record with no login. The page then goes back to the Directory. */
export async function deleteBrokerRecordAction(brokerId: string): Promise<ActionResponse<null>> {
  try {
    await brokerDoor.deleteBrokerRecord(brokerId);
    refresh();
    return { success: true, data: null, message: "Deleted." };
  } catch (error) {
    return actionError(error, "Couldn't delete them.");
  }
}
