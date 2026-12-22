"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as payoutsDoor from "./owner-payouts.data";

/**
 * How owners are paid (owner portal) and paying owners (admin): thin wrappers
 * over owner-payouts.data.ts, which checks who's asking.
 */

/** Payout changes show on the owner faces, Money, Today, the trip pages and the owner portal. */
function refresh() {
  revalidatePath("/admin/directory", "layout");
  revalidatePath("/admin/money");
  revalidatePath("/admin");
  revalidatePath("/admin/trips", "layout");
  revalidatePath("/owner", "layout");
}

async function run<T>(
  work: () => Promise<T>,
  fallback: string,
  message?: string | ((result: T) => string)
): Promise<ActionResponse<T>> {
  try {
    const data = await work();
    refresh();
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

// ── Owner portal ────────────────────────────────────────────────────────────

/** Returns the Stripe page to send them to. */
export async function startMyDirectDepositAction() {
  return run(() => payoutsDoor.startMyDirectDeposit(), "Couldn't open direct deposit setup.");
}

export async function openMyStripeDashboardAction() {
  return run(() => payoutsDoor.openMyStripeDashboard(), "Couldn't open your Stripe dashboard.");
}

export async function saveMyZelleAction(input: unknown) {
  return run(() => payoutsDoor.saveMyZelle(input), "Couldn't save your Zelle.", "Saved.");
}

export async function chooseMyPayoutMethodAction(method: string) {
  return run(
    () => payoutsDoor.chooseMyPayoutMethod(method),
    "Couldn't change how you're paid.",
    "Saved."
  );
}

// ── Admin ───────────────────────────────────────────────────────────────────

export async function recordOwnerZellePayoutAction(accountId: string, input: unknown) {
  return run(
    () => payoutsDoor.recordOwnerZellePayout(accountId, input),
    "Couldn't record the payout.",
    "Payout recorded."
  );
}

export async function releaseOwnerPayAction(input: unknown) {
  return run(
    () => payoutsDoor.releaseOwnerPay(input),
    "Couldn't release the pay.",
    "Released. It goes to their bank on the next morning's run."
  );
}

export async function approveOwnerPayoutDetailsAction(accountId: string, input: unknown) {
  return run(
    () => payoutsDoor.approveOwnerPayoutDetails(accountId, input),
    "Couldn't approve their payout details.",
    "Approved. Their pay can be released to it now."
  );
}

export async function voidOwnerPayoutAction(input: unknown) {
  return run(
    () => payoutsDoor.voidOwnerPayout(input),
    "Couldn't void the payout.",
    "Payout voided. The history keeps both rows."
  );
}

export async function refreshOwnerDirectDepositAction(accountId: string) {
  return run(
    () => payoutsDoor.refreshOwnerDirectDeposit(accountId),
    "Couldn't check with Stripe.",
    (setup) =>
      setup.stripeReady ? "Direct deposit is ready." : "Stripe still needs details from them."
  );
}
