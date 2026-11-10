import { zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
import type { OwnerPayoutSetup } from "../payout.types";

/**
 * Where an owner's pay may go (Luke's B39): KOS pays a Zelle or a bank only
 * once a super admin has approved it as it stands. A new or changed one, the
 * owner's first included, waits for their Approve, and so does every payout
 * to it meanwhile. Anyone who may enter one (the owner, an admin) can, but
 * only a super admin approves. Approving takes what waits of the Zelle, the
 * Stripe account and its bank as they are; a change to any of them after
 * that waits again.
 * The bank is told apart by its last four digits (KOS never sees more).
 * Pure, client-safe.
 */

/** An owner's payout details now, and what was approved last. */
export interface PayoutApprovalFacts {
  zelleContact: string | null;
  stripeAccountId: string | null;
  stripePayoutsEnabled: boolean;
  stripeBankLast4: string | null;
  approvedZelleContact: string | null;
  approvedStripeAccountId: string | null;
  approvedBankLast4: string | null;
  payoutApprovedAt: Date | null;
}

/** "APPROVED", "WAITING" for a super admin, or null with nothing to approve. */
export type ApprovalState = "APPROVED" | "WAITING";

/** The Zelle on file: approved, waiting, or null with none. */
export function zelleApproval(a: PayoutApprovalFacts): ApprovalState | null {
  if (!a.zelleContact) return null;
  return a.payoutApprovedAt !== null && a.approvedZelleContact === a.zelleContact
    ? "APPROVED"
    : "WAITING";
}

/** The direct deposit bank: approved, waiting, or null until Stripe can pay them. */
export function bankApproval(a: PayoutApprovalFacts): ApprovalState | null {
  if (!a.stripeAccountId || !a.stripePayoutsEnabled) return null;
  return a.payoutApprovedAt !== null &&
    a.approvedStripeAccountId === a.stripeAccountId &&
    a.approvedBankLast4 === a.stripeBankLast4
    ? "APPROVED"
    : "WAITING";
}

/** Something entered waits for a super admin's Approve. */
export function awaitsApproval(a: PayoutApprovalFacts): boolean {
  return zelleApproval(a) === "WAITING" || bankApproval(a) === "WAITING";
}

/** How an owner gets paid, as the owner portal and the admin owner page show it. */
export function payoutSetupFrom(
  row: PayoutApprovalFacts & { payoutMethod: "STRIPE" | "ZELLE" | null }
): OwnerPayoutSetup {
  return {
    payoutMethod: row.payoutMethod,
    zelleContact: row.zelleContact,
    stripeStarted: Boolean(row.stripeAccountId),
    stripeReady: Boolean(row.stripeAccountId) && row.stripePayoutsEnabled,
    stripeBankLast4: row.stripeBankLast4,
    zelleApproval: zelleApproval(row),
    bankApproval: bankApproval(row),
    waiting: waitingWords(row),
  };
}

/**
 * What Approve takes: only what waits (waitingWords, all the super admin is
 * shown), as it stands now; the rest stays as approved before. A bank Stripe
 * can't pay out to yet isn't shown, so it isn't approved: it waits once
 * Stripe is ready.
 */
export function approvedSnapshot(a: PayoutApprovalFacts): {
  approvedZelleContact: string | null;
  approvedStripeAccountId: string | null;
  approvedBankLast4: string | null;
} {
  const bank = bankApproval(a) === "WAITING";
  return {
    approvedZelleContact: zelleApproval(a) === "WAITING" ? a.zelleContact : a.approvedZelleContact,
    approvedStripeAccountId: bank ? a.stripeAccountId : a.approvedStripeAccountId,
    approvedBankLast4: bank ? a.stripeBankLast4 : a.approvedBankLast4,
  };
}

/**
 * What waits for approval, one line each, with what was approved before:
 * "Zelle sam.r@example.com (was sam@example.com)", "New bank •••4421". Empty
 * when nothing waits.
 */
export function waitingWords(a: PayoutApprovalFacts): string[] {
  const lines: string[] = [];
  if (zelleApproval(a) === "WAITING" && a.zelleContact) {
    const was = a.approvedZelleContact ? ` (was ${zelleLabel(a.approvedZelleContact)})` : "";
    lines.push(`Zelle ${zelleLabel(a.zelleContact)}${was}`);
  }
  if (bankApproval(a) === "WAITING") {
    const before = a.payoutApprovedAt !== null && a.approvedStripeAccountId !== null;
    const was =
      before && a.approvedBankLast4 && a.approvedBankLast4 !== a.stripeBankLast4
        ? ` (was •••${a.approvedBankLast4})`
        : "";
    lines.push(
      `${before ? "New bank" : "Bank"} ${a.stripeBankLast4 ? `•••${a.stripeBankLast4}` : "on Stripe"}${was}`
    );
  }
  return lines;
}
