import { nextPayoutRun, payoutRunAt } from "@/features/owner-payouts/domain/payout-date";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import type { OwnerAccountKind, OwnerAccountRole, OwnerPayoutMethod } from "./owner-accounts.types";

export const OWNER_ROLE_LABELS: Record<OwnerAccountRole, { label: string; description: string }> = {
  OWNER: { label: "Owner", description: "Everything, including earnings and how they're paid." },
  MANAGER: { label: "Manager", description: "Boats, calendar and charters. No payouts or earnings." },
};

export const OWNER_KIND_LABELS: Record<OwnerAccountKind, string> = {
  INDIVIDUAL: "Individual",
  BUSINESS: "Business",
};

/** Also labels payout history, where OUTSIDE_APP marks trips paid before the app tracked payouts. */
export const PAYOUT_METHOD_LABELS: Record<OwnerPayoutMethod | "OUTSIDE_APP", string> = {
  STRIPE: "Direct deposit",
  ZELLE: "Zelle",
  OUTSIDE_APP: "Paid outside the app",
};

/** A Zelle email as is, a Zelle phone as +1 (305) 555-0142. */
export const zelleLabel = (contact: string) =>
  contact.includes("@") ? contact : formatPhoneNumberForDisplay(contact);

/**
 * When the daily run pays a charter that ends at `tripEnd`, in the trip's
 * `timezone`: the first run on the local day after the trip (rule 11.2,
 * PORTALS 8.6), or the next run once that one has passed (never in the
 * past). Screens print this date in the trip's zone, never "the day after".
 */
export function autoPayoutDate(tripEnd: Date, timezone: string, now = new Date()): Date {
  const due = payoutRunAt(tripEnd, timezone);
  const next = nextPayoutRun(now);
  return due.getTime() >= next.getTime() ? due : next;
}

/** Invites stay open for two weeks. */
export const INVITE_DAYS = 14;

/** The owner portal remembers which owner a person with several is looking at. */
export const OWNER_ACCOUNT_COOKIE = "kos_owner_account";
