"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as ownerDoor from "./owner.data";

/** The owner portal's actions: thin wrappers over owner.data.ts, which checks who's asking. */

async function run<T>(
  work: () => Promise<T>,
  fallback: string,
  message?: string | ((data: T) => string),
  boatId?: string | null
): Promise<ActionResponse<T>> {
  try {
    const data = await work();
    revalidatePath("/owner", "layout");
    if (boatId) revalidatePath(`/boats/${boatId}`);
    return {
      success: true,
      data,
      message: typeof message === "function" ? message(data) : message,
    };
  } catch (error) {
    unstable_rethrow(error);
    return actionError(error, fallback);
  }
}

const boatIdOf = (raw: unknown) => {
  const id = (raw as { boatId?: unknown } | null)?.boatId;
  return typeof id === "string" ? id : null;
};

export async function blockMyDatesAction(raw: unknown) {
  return run(
    () => ownerDoor.blockMyDates(raw),
    "Couldn't block those dates.",
    "Dates blocked.",
    boatIdOf(raw)
  );
}

export async function unblockMyDatesAction(blockId: string) {
  return run(
    () => ownerDoor.unblockMyDates(blockId),
    "Couldn't remove the block.",
    "Block removed."
  );
}

export async function setMyNetRatesAction(raw: unknown) {
  return run(
    () => ownerDoor.setMyNetRates(raw),
    "Couldn't save your rates.",
    (r) => (r.staffNotified ? "Rates saved. The KOS team has been told." : "No changes to save."),
    boatIdOf(raw)
  );
}

/** Yes, I can / Can't do it on a request (PORTALS 9.10). */
export async function answerMyRequestAction(raw: unknown) {
  return run(
    () => ownerDoor.answerMyRequest(raw),
    "Couldn't save your answer.",
    (r) =>
      r.outcome === "YES"
        ? "Thanks. KOS will take it from here."
        : r.outcome === "NO"
          ? r.blocked
            ? "Thanks. The dates are blocked on your calendar."
            : "Thanks. KOS will take it from here."
          : r.outcome === "DATE_TAKEN"
            ? "That date was taken in the meantime. KOS will be in touch."
            : r.outcome === "ALREADY"
              ? "Your answer is already in."
              : "That charter is closed."
  );
}

// ── The boat page (PORTALS 4.2) ──

export async function connectMyCalendarAction(boatId: string, input: { name: string; icalUrl: string }) {
  return run(
    () => ownerDoor.connectMyCalendar({ boatId, ...input }),
    "Couldn't connect that calendar.",
    (r) => (r.syncError ? `Connected, but it didn't sync: ${r.syncError}` : "Calendar connected."),
    boatId
  );
}

export async function syncMyCalendarAction(calendarId: string) {
  return run(
    () => ownerDoor.syncMyCalendar(calendarId),
    "Couldn't sync that calendar.",
    (r) => `${r.eventCount} ${r.eventCount === 1 ? "event" : "events"} imported.`
  );
}

export async function setMyCalendarEnabledAction(calendarId: string, enabled: boolean) {
  return run(
    () => ownerDoor.setMyCalendarEnabled(calendarId, enabled),
    "Couldn't change that calendar.",
    enabled ? "Sync resumed." : "Sync paused."
  );
}

export async function removeMyCalendarAction(calendarId: string) {
  return run(() => ownerDoor.removeMyCalendar(calendarId), "Couldn't remove that calendar.", "Calendar removed.");
}

/** "Ask me before each booking", on or off. */
export async function setMyBoatApprovalAction(raw: unknown) {
  return run(
    () => ownerDoor.setMyBoatApproval(raw),
    "Couldn't save that.",
    (r) => (r.changed ? "Saved. It applies to new requests." : "No change to save."),
    boatIdOf(raw)
  );
}

/** One listing row (photos, details, insurance): live at once, logged for the team. */
export async function updateMyBoatListingAction(boatId: string, patch: unknown) {
  return run(
    () => ownerDoor.updateMyBoatListing(boatId, patch),
    "Couldn't save that.",
    (r) => (r.changed ? "Saved. It's live." : "No changes to save."),
    boatId
  );
}

// ── "Problem with this charter? Tell KOS" (PORTALS 9.11) ──

export async function reportCharterProblemAction(raw: unknown) {
  return run(() => ownerDoor.reportCharterProblem(raw), "Couldn't send that to KOS.", "Sent. KOS will be in touch.");
}

export async function reportProblemByLinkAction(token: string, raw: unknown) {
  try {
    const data = await ownerDoor.reportProblemByLink(token, raw);
    return { success: true, data, message: "Sent. KOS will be in touch." } satisfies ActionResponse<typeof data>;
  } catch (error) {
    unstable_rethrow(error);
    return actionError(error, "Couldn't send that to KOS.");
  }
}

// ── "Open as owner" (PORTALS 9.7) ──

/** The owner face's Open as owner: admins only; opens the portal, read-only. */
export async function openAsOwnerAction(accountId: string) {
  await ownerDoor.openAsOwner(accountId);
  redirect("/owner");
}

/** Back to admin: ends the read-only view and returns to the owner face. */
export async function exitOwnerViewAction() {
  redirect(await ownerDoor.exitOwnerView());
}
